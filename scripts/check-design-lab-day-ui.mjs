import { chromium, expect } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import sharp from "sharp";

const base = process.env.DESIGN_LAB_URL || "http://127.0.0.1:3000";
const output = "artifacts/design-lab-day";
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ headless: true });
const results = [], api = [], errors = [], hydration = [];
function track(page) {
  page.on("request", request => { if (new URL(request.url()).pathname.startsWith("/api/")) api.push(request.url()); });
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => { if (message.type() === "error" && /hydration|didn't match|hydrated but/i.test(message.text())) hydration.push(message.text()); });
}
async function cdpSession(page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("DOM.enable"); await cdp.send("CSS.enable"); return cdp;
}
async function fonts(cdp, selector) {
  const { root } = await cdp.send("DOM.getDocument");
  const { nodeId } = await cdp.send("DOM.querySelector", { nodeId: root.nodeId, selector });
  return (await cdp.send("CSS.getPlatformFontsForNode", { nodeId })).fonts;
}
async function shot(page, name, selector = "#day-experience") {
  // Extract from a document screenshot so tall mobile sections don't move fixed UI into the crop.
  const box = await page.locator(selector).evaluate(element => {
    const rect = element.getBoundingClientRect(); return { left: Math.floor(rect.left + scrollX), top: Math.floor(rect.top + scrollY), width: Math.ceil(rect.width), height: Math.ceil(rect.height) };
  });
  const png = await page.screenshot({ fullPage: true, animations: "disabled" });
  await sharp(png).extract(box).toFile(`${output}/${name}.png`);
}
async function axe(page, withDialog = false) {
  const result = await page.evaluate(async include => {
    const result = await window.axe.run({ include }, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21aa"] } });
    return { violations: result.violations.map(item => ({ id: item.id, impact: item.impact, nodes: item.nodes.map(node => ({ target: node.target, summary: node.failureSummary })) })), incomplete: result.incomplete.map(item => ({ id: item.id, targets: item.nodes.map(node => node.target) })) };
  }, withDialog ? [["#day-experience"], ["dialog"]] : [["#day-experience"]]);
  expect(result.violations).toEqual([]);
  // axe marks dynamic menu aria-controls as controlsWithinPopup even with a live target.
  // Verify every reference against the actual DOM instead of treating incomplete as a pass.
  const references = await page.locator("#day-experience [aria-controls]").evaluateAll(elements => elements.map(element => {
    const id = element.getAttribute("aria-controls"), target = document.getElementById(id);
    return { id, exists: Boolean(target), popup: element.hasAttribute("aria-haspopup"), expanded: element.getAttribute("aria-expanded"), targetRole: target?.getAttribute("role"), targetVisible: Boolean(target && target.getClientRects().length) };
  }));
  expect(references.every(item => item.exists && (!item.popup || (item.expanded === "true" && item.targetRole === "menu" && item.targetVisible)))).toBe(true);
  result.references = references;
  expect(result.incomplete.every(item => ["color-contrast", "aria-valid-attr-value"].includes(item.id))).toBe(true);
  return result;
}
try {
  for (const [device, width, height] of [["desktop", 1440, 1000], ["tablet", 1024, 1000], ["mobile", 390, 844], ["small-mobile", 320, 740]]) {
    const context = await browser.newContext({ viewport: { width, height }, isMobile: width < 600, hasTouch: width < 600 });
    const page = await context.newPage(); track(page);
    await page.route("**/api/**", route => route.abort());
    await page.goto(`${base}/design-lab/brand-v1#day-experience`, { waitUntil: "networkidle", timeout: 120_000 });
    await page.addStyleTag({ content: "nextjs-portal{display:none!important}" });
    await page.addScriptTag({ path: "node_modules/axe-core/axe.min.js" });
    const root = page.locator("[data-niu-font-state]");
    const scene = page.locator("#day-experience");
    const nav = page.getByRole("navigation", { name: "牛棚体验导航" });
    const dayCount = scene.locator("[data-day-count]");
    const sign = scene.getByRole("button", { name: "签到，记录今天", exact: true });
    const receipt = scene.getByRole("button", { name: "查看签到提示", exact: true });
    const search = scene.getByRole("searchbox", { name: "搜索牛棚内容" });
    const tablist = scene.getByRole("tablist", { name: "牛棚一天的内容" });
    await expect(root).toHaveAttribute("data-niu-type", "island");
    await expect(root).toHaveAttribute("data-niu-font-state", "loaded");
    await expect(dayCount).toHaveText("7");
    await scene.scrollIntoViewIfNeeded();
    const cdp = await cdpSession(page);
    const navFonts = await fonts(cdp, '#day-experience nav > button');
    expect(navFonts.some(font => font.isCustomFont && font.familyName.includes("Noto Sans SC"))).toBe(true);
    await dayCount.scrollIntoViewIfNeeded();
    const numberFonts = await fonts(cdp, '[data-day-count]');
    expect(numberFonts.some(font => font.isCustomFont && font.familyName.includes("Nunito"))).toBe(true);
    const accessibility = { idle: await axe(page) };
    const palette = await scene.evaluate(element => {
      const style = getComputedStyle(element);
      return Object.fromEntries(["cream", "paper", "sage", "forest", "honey", "ink", "muted"].map(name => [name, style.getPropertyValue(`--niu-${name}`).trim()]).concat([["danger", style.getPropertyValue("--day-danger").trim()]]));
    });
    const luminance = color => {
      const parts = [1, 3, 5].map(index => parseInt(color.slice(index, index + 2), 16) / 255).map(value => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4);
      return parts[0] * .2126 + parts[1] * .7152 + parts[2] * .0722;
    };
    const contrast = [["ink", "cream"], ["muted", "cream"], ["muted", "paper"], ["forest", "sage"], ["cream", "forest"], ["ink", "honey"], ["danger", "cream"]].map(([foreground, background]) => {
      const values = [luminance(palette[foreground]), luminance(palette[background])].sort((a, b) => a - b);
      return { foreground, background, ratio: (values[1] + .05) / (values[0] + .05) };
    });
    expect(contrast.every(pair => pair.ratio >= 4.5)).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const targets = await scene.locator('button:visible:not(:disabled), select:visible:not(:disabled), input[type="search"]:visible, a:visible').evaluateAll(elements => elements.map(element => ({ text: element.textContent.trim() || element.getAttribute("aria-label"), width: element.getBoundingClientRect().width, height: element.getBoundingClientRect().height })));
    expect(targets.every(target => target.height >= 44 && target.width >= 24)).toBe(true);
    await shot(page, `${device}-brand-island`);
    await scene.getByRole("button", { name: "Current 视觉", exact: true }).click();
    await expect(root).toHaveAttribute("data-niu-theme", "current");
    await shot(page, `${device}-current-island`);
    await scene.getByRole("button", { name: "Brand V1 视觉", exact: true }).click();
    const unchangedColorSize = await nav.getByRole("button", { name: "首页", exact: true }).evaluate(element => ({ color: getComputedStyle(element).color, size: getComputedStyle(element).fontSize }));
    await scene.getByRole("button", { name: "Current 字体对比", exact: true }).click();
    expect(await nav.getByRole("button", { name: "首页", exact: true }).evaluate(element => ({ color: getComputedStyle(element).color, size: getComputedStyle(element).fontSize }))).toEqual(unchangedColorSize);
    await shot(page, `${device}-brand-current-font`);
    await scene.getByRole("button", { name: "Island 字体对比", exact: true }).click();

    const home = nav.getByRole("button", { name: "首页", exact: true });
    await page.keyboard.press("Tab"); await home.focus();
    expect(await home.evaluate(element => getComputedStyle(element).outlineStyle)).toBe("solid");
    await page.keyboard.press("Space"); await expect(home).toHaveAttribute("aria-current", "page");
    if (width > 600) {
      await home.hover(); await page.waitForTimeout(230);
      await expect.poll(() => home.evaluate(element => new DOMMatrix(getComputedStyle(element).transform).m42)).toBeCloseTo(-1, 2);
      await home.hover();
      await page.mouse.down(); await page.waitForTimeout(260);
      await expect.poll(() => home.evaluate(element => new DOMMatrix(getComputedStyle(element).transform).m42)).toBeCloseTo(1, 2);
      await page.mouse.up();
    }
    const interaction = nav.getByRole("button", { name: "互动", exact: true });
    await interaction.focus(); await page.keyboard.press("ArrowDown");
    let menu = scene.getByRole("menu", { name: "互动体验菜单" });
    await expect(menu.getByRole("menuitemradio", { name: "牛棚日常" })).toBeFocused();
    await page.keyboard.press("ArrowDown"); await page.keyboard.press("Enter");
    await expect(interaction).toBeFocused();
    await expect(tablist.getByRole("tab", { name: "我的勋章" })).toHaveAttribute("aria-selected", "true");
    await interaction.click(); await expect(menu).toBeVisible();
    accessibility.dropdown = await axe(page);
    if (width <= 760) await page.screenshot({ path: `${output}/${device}-dropdown.png`, animations: "disabled" });
    else await shot(page, `${device}-dropdown`);
    await page.keyboard.press("Escape"); await expect(interaction).toBeFocused();
    await interaction.click();
    if (width <= 760) await page.getByRole("button", { name: "收起互动体验菜单" }).click();
    await search.click(); await expect(menu).toHaveCount(0); await expect(search).toBeFocused();
    await interaction.focus(); await page.keyboard.press("ArrowDown"); await page.keyboard.press("Tab");
    await expect(menu).toHaveCount(0); await expect(nav.getByRole("button", { name: "弹幕", exact: true })).toBeFocused();
    const more = nav.getByRole("button", { name: "更多", exact: true });
    await more.focus(); await page.keyboard.press("ArrowUp");
    menu = scene.getByRole("menu", { name: "更多体验菜单" });
    await expect(menu.getByRole("menuitemradio", { name: "互动须知" })).toBeFocused();
    await page.keyboard.press("ArrowDown"); await expect(menu.getByRole("menuitemradio", { name: "关于牛棚" })).toBeFocused();
    await page.keyboard.press("End"); await page.keyboard.press("Home"); await page.keyboard.press("Enter");
    await expect(more).toBeFocused(); await expect(more).toHaveAttribute("aria-current", "page");

    await sign.focus(); await page.keyboard.press("Space");
    const dialog = page.getByRole("dialog", { name: "今天也来牛棚啦！" });
    await expect(dialog).toBeVisible();
    expect(await page.evaluate(() => document.body.style.overflow)).toBe("hidden");
    for (const key of ["Tab", "Shift+Tab"]) for (let i = 0; i < 5; i++) { await page.keyboard.press(key); expect(await dialog.evaluate(element => element.contains(document.activeElement))).toBe(true); }
    accessibility.modal = await axe(page, true);
    await page.screenshot({ path: `${output}/${device}-modal.png`, animations: "disabled" });
    const modalFonts = await fonts(cdp, "dialog p");
    expect(modalFonts.some(font => font.isCustomFont && font.familyName.includes("Noto Sans SC"))).toBe(true);
    await page.keyboard.press("Escape"); await expect(sign).toBeFocused(); await expect(dayCount).toHaveText("7");
    await sign.click(); await dialog.getByRole("button", { name: "取消", exact: true }).click(); await expect(sign).toBeFocused();
    await sign.click();
    await dialog.getByRole("button", { name: "确认签到", exact: true }).evaluate(button => { button.click(); button.click(); });
    await expect(dayCount).toHaveText("8"); await expect(scene.getByRole("button", { name: "今日已签到" })).toBeDisabled(); await expect(receipt).toBeFocused();
    expect(await page.evaluate(() => document.body.style.overflow)).toBe("");
    let toast = scene.getByRole("group", { name: "签到提示", exact: true });
    await expect(toast).toBeVisible(); await expect(toast).toContainText("签到成功！今天又多了一天陪伴。");
    await page.screenshot({ path: `${output}/${device}-toast.png`, animations: "disabled" });
    accessibility.toast = await axe(page);
    await expect(toast).toHaveCount(0, { timeout: 5000 });
    await receipt.click(); await expect(toast).toBeVisible();
    await toast.getByRole("button", { name: "关闭签到提示" }).focus(); await page.keyboard.press("Enter");
    await expect(toast).toHaveCount(0); await expect(receipt).toBeFocused();
    await scene.getByRole("button", { name: "收起体验" }).click();
    await expect(scene.locator("#day-body")).toBeHidden();
    await scene.getByRole("button", { name: "继续体验" }).click(); await expect(dayCount).toHaveText("8");
    await tablist.getByRole("tab", { name: "我的勋章" }).focus(); await page.keyboard.press("ArrowRight");
    await expect(tablist.getByRole("tab", { name: "陪伴记录" })).toHaveAttribute("aria-selected", "true");
    await expect(scene.getByRole("tabpanel", { name: "陪伴记录" })).toContainText("8 天");
    await shot(page, `${device}-tabs-and-overview`);
    await page.keyboard.press("Home"); await expect(tablist.getByRole("tab", { name: "牛棚日常" })).toBeFocused();

    await search.fill("牛".repeat(33)); await page.keyboard.press("Enter");
    await expect(search).toHaveAttribute("aria-invalid", "true"); await expect(scene.getByRole("alert")).toContainText("32");
    accessibility.error = await axe(page);
    await search.fill("午后"); await page.keyboard.press("Enter");
    await expect(scene.locator("li")).toHaveCount(1);
    await search.dispatchEvent("compositionstart", { data: "" });
    await search.fill("牛崽"); await page.keyboard.press("Enter");
    await expect(scene.getByRole("status").first()).toContainText("关键词：午后");
    await search.dispatchEvent("compositionend", { data: "牛崽" }); await page.keyboard.press("Enter");
    await expect(scene.getByRole("status").first()).toContainText("关键词：牛崽");
    await search.fill(""); await page.keyboard.press("Enter");
    await scene.getByRole("combobox", { name: "体验内容类型" }).selectOption("medals");
    await scene.getByRole("checkbox", { name: "只看已收藏" }).check(); await expect(scene.locator("li")).toHaveCount(1);
    await scene.getByRole("combobox", { name: "体验内容类型" }).selectOption("records"); await expect(scene.locator("li")).toHaveCount(0);
    await scene.getByRole("checkbox", { name: "只看已收藏" }).uncheck(); await expect(scene.locator("li")).toHaveCount(1);
    const enabled = scene.getByRole("switch", { name: "启用搜索" });
    await enabled.uncheck(); await expect(search).toBeDisabled(); await expect(scene.getByRole("button", { name: "搜索片段" })).toBeDisabled();
    await enabled.check(); await expect(search).toBeEnabled();
    await page.getByRole("switch", { name: "减少动画", exact: true }).check();
    await interaction.click();
    expect(await scene.getByRole("menu").evaluate(element => getComputedStyle(element).animationName)).toBe("none");
    await page.keyboard.press("Escape");
    await page.getByRole("switch", { name: "减少动画", exact: true }).uncheck();
    await page.emulateMedia({ reducedMotion: "reduce" });
    await interaction.click();
    expect(await scene.getByRole("menu").evaluate(element => getComputedStyle(element).animationName)).toBe("none");
    await page.keyboard.press("Escape");
    await receipt.click();
    expect(await toast.evaluate(element => getComputedStyle(element).animationName)).toBe("none");
    await toast.getByRole("button", { name: "关闭签到提示" }).click(); await expect(toast).toHaveCount(0);
    await shot(page, `${device}-reduced`);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await scene.getByRole("button", { name: "重置这一天", exact: true }).click(); await expect(dayCount).toHaveText("7"); await expect(sign).toBeEnabled();
    results.push({ device, width, navFonts, numberFonts, modalFonts, targets, accessibility, contrast, keyboard: true, menuDismissAndFocus: true, checkinIdempotent: true, collapseState: true, toastManualAndAutomatic: true, imeComposition: "synthetic events", formValidation: true, disabled: true, reducedMotion: true, overflow: false });
    console.log(`${device}: day flow, keyboard, forms, fonts, motion and axe passed`);
    await context.close();
  }

  // Default Island, cold cache: hold fonts to observe actual fallback and layout swap.
  const fontLoading = [];
  for (const width of [1440, 390]) {
    const context = await browser.newContext({ viewport: { width, height: 900 } });
    const page = await context.newPage(); track(page);
    let release; const gate = new Promise(resolve => { release = resolve; });
    const fontRequests = [];
    await page.route("**/design-lab/fonts/island-v1/*.woff2", async route => { fontRequests.push(route.request().url()); await gate; await route.continue(); });
    await page.goto(`${base}/design-lab/brand-v1#day-experience`, { waitUntil: "domcontentloaded" });
    await expect.poll(() => fontRequests.length).toBe(6);
    const home = page.locator("#day-experience nav > button").first(); await home.scrollIntoViewIfNeeded();
    const before = await home.boundingBox(); const cdp = await cdpSession(page);
    const fallback = await fonts(cdp, "#day-experience nav > button");
    expect(fallback.some(font => !font.isCustomFont)).toBe(true);
    const pending = await cdp.send("Page.captureScreenshot", { format: "png" }); await writeFile(`${output}/font-loading-${width}.png`, Buffer.from(pending.data, "base64"));
    release(); await expect(page.locator("[data-niu-font-state]")).toHaveAttribute("data-niu-font-state", "loaded");
    await page.evaluate(() => document.fonts.ready);
    const after = await home.boundingBox();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    fontLoading.push({ width, before, after, fallback });
    await context.close();
  }
  expect(api).toEqual([]); expect(errors).toEqual([]); expect(hydration).toEqual([]);
  await writeFile(`${output}/results.json`, JSON.stringify({ results, fontLoading, api, errors, hydration }, null, 2));
  console.log("All final acceptance checks passed; artifacts/design-lab-day/results.json written");
} finally { await browser.close(); }
