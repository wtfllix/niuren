import { chromium, expect } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import sharp from "sharp";

const base = process.env.DESIGN_LAB_URL || "http://127.0.0.1:3000";
const output = "artifacts/brand-v1";
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ headless: true });
const errors = [];
const hydration = [];
const requests = [];
const results = [];
const mock = async route => {
  const path = new URL(route.request().url()).pathname;
  const body = path.includes("announcements") ? { announcement: null }
    : path.includes("/map/stats") ? { provinceStats: [], cityStats: [], overseasCount: 0 }
    : path.includes("community/status") ? { enabled: false }
    : path.includes("/account/check-in") ? { checkin: { checkedInToday: false, totalDays: 7 } }
    : path.includes("/account") ? { enabled: false, user: null }
    : path.includes("visitors") ? { enabled: false }
    : { enabled: false, comments: [], items: [], notifications: [] };
  await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
};
const track = page => {
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => { if (/hydration|didn't match|hydrated but/i.test(message.text()) && message.type() === "error") hydration.push(message.text()); });
};
async function loaded(page) {
  await page.evaluate(async () => { await document.fonts.ready; });
  await page.addStyleTag({ content: "nextjs-portal{display:none!important}" });
}
async function screenshot(page, name) {
  await page.screenshot({ path: `${output}/${name}.png`, fullPage: true, animations: "disabled" });
}
async function readStyles(page) {
  return page.evaluate(() => Object.fromEntries(["body", ".site-header", ".brand-logo", ".nav-bubble", ".account-panel", ".niuzai-map-board"].map(selector => {
    const element = document.querySelector(selector);
    if (!element) return [selector, null];
    const style = getComputedStyle(element);
    return [selector, Object.fromEntries(["color", "fontFamily", "backgroundColor", "borderRadius", "boxShadow", "width", "padding"].map(name => [name, style[name]]))];
  })));
}
try {
  for (const [device, width, height] of [["desktop", 1440, 1000], ["tablet", 820, 1180], ["mobile", 390, 844], ["small-mobile", 320, 740]]) {
    const touch = width <= 640;
    const context = await browser.newContext({ viewport: { width, height }, reducedMotion: "no-preference", isMobile: touch, hasTouch: touch });
    const page = await context.newPage();
    track(page);
    page.on("request", request => {
      if (new URL(request.url()).pathname.startsWith("/api/")) requests.push({ device, url: request.url(), method: request.method() });
    });
    // Block any accidental API use while still recording it; a simulation must issue none.
    await page.route("**/api/**", mock);
    const response = await page.goto(`${base}/design-lab/brand-v1`, { waitUntil: "networkidle", timeout: 120_000 });
    expect(response.status()).toBe(200);
    await loaded(page);
    const scope = page.locator("div[data-niu-theme]").first();
    await expect(scope).toHaveAttribute("data-niu-theme", "brand");
    await expect(scope).toHaveAttribute("data-niu-depth", "medium");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.locator("#brand-story").scrollIntoViewIfNeeded();
    for (const image of await scope.locator("img:visible").all()) await image.scrollIntoViewIfNeeded();
    await expect.poll(() => scope.locator("img:visible").evaluateAll(images => images.every(image => image.complete && image.naturalWidth > 0))).toBe(true);
    await page.evaluate(() => scrollTo(0, 0));
    await screenshot(page, `${device}-brand`);
    await page.locator("#brand-story").screenshot({ path: `${output}/${device}-brand-card.png`, animations: "disabled" });
    const content = await page.locator("#cards").textContent();
    await page.getByRole("button", { name: "Current 当前视觉" }).click();
    await expect(scope).toHaveAttribute("data-niu-theme", "current");
    expect(await page.locator("#cards").textContent()).toBe(content);
    await page.evaluate(() => scrollTo(0, 0));
    await screenshot(page, `${device}-current`);
    await page.locator("#brand-story").screenshot({ path: `${output}/${device}-current-card.png`, animations: "disabled" });
    await page.getByRole("button", { name: "Brand V1 推荐方案" }).click();
    const primary = page.locator('#buttons button[data-material="honey"][data-variant="primary"]').first();
    await page.keyboard.press("Tab");
    await primary.focus();
    expect(await primary.evaluate(element => getComputedStyle(element).outlineStyle)).toBe("solid");
    await page.keyboard.press("Enter");
    await expect(page.getByRole("status").first()).toContainText("Honey Surface");
    if (!touch) {
      await primary.hover(); await page.waitForTimeout(250);
      expect(await primary.evaluate(element => getComputedStyle(element).transform)).toBe("matrix(1, 0, 0, 1, 0, -2)");
      if (device === "desktop") await page.locator("#buttons").screenshot({ path: `${output}/desktop-hover.png` });
      await primary.hover();
      await page.mouse.down(); await page.waitForTimeout(250);
      expect(await primary.evaluate(element => getComputedStyle(element).transform)).toBe("matrix(1, 0, 0, 1, 0, 2)");
      if (device === "desktop") await page.locator("#buttons").screenshot({ path: `${output}/desktop-pressed.png` });
      await page.mouse.up();
    } else {
      await primary.tap();
    }
    const depths = [];
    for (const value of ["low", "medium", "high"]) {
      await page.getByRole("combobox", { name: "立体强度" }).selectOption(value);
      await page.mouse.move(0, 0); await primary.blur(); await page.waitForTimeout(250);
      depths.push(await primary.evaluate(element => getComputedStyle(element).boxShadow));
      if (device === "desktop") await page.locator("#buttons").screenshot({ path: `${output}/desktop-depth-${value}.png` });
    }
    expect(new Set(depths).size).toBe(3);
    await page.getByRole("combobox", { name: "立体强度" }).selectOption("medium");
    await page.getByRole("textbox", { name: "居民昵称" }).fill("小花园住客");
    await page.getByRole("combobox", { name: "喜欢的小角落" }).selectOption("desk");
    await page.getByRole("checkbox", { name: "收藏牛棚的新鲜故事" }).uncheck();
    await page.getByRole("switch", { name: "安静陪伴模式" }).uncheck();
    await page.getByRole("tab", { name: "日常片段" }).focus();
    await page.keyboard.press("ArrowRight");
    await expect(page.getByRole("tab", { name: "我的收藏" })).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("End");
    await expect(page.getByRole("tab", { name: "手写小记" })).toBeFocused();
    await page.getByRole("button", { name: "Current 当前视觉" }).click();
    await expect(page.getByRole("textbox", { name: "居民昵称" })).toHaveValue("小花园住客");
    await expect(page.getByRole("combobox", { name: "喜欢的小角落" })).toHaveValue("desk");
    await expect(page.getByRole("checkbox", { name: "收藏牛棚的新鲜故事" })).not.toBeChecked();
    await expect(page.getByRole("switch", { name: "安静陪伴模式" })).not.toBeChecked();
    await page.getByRole("button", { name: "Brand V1 推荐方案" }).click();
    await page.getByRole("switch", { name: "减少动画" }).check();
    if (!touch) await primary.hover();
    expect(await primary.evaluate(element => getComputedStyle(element).transitionDuration.split(",").every(value => parseFloat(value) === 0))).toBe(true);
    expect(await primary.evaluate(element => new DOMMatrix(getComputedStyle(element).transform).m42)).toBe(0);
    await page.getByRole("switch", { name: "减少动画" }).uncheck();
    await page.emulateMedia({ reducedMotion: "reduce" });
    // Existing global reduced-motion CSS forces 0.01ms !important; tokens still set 0ms.
    await expect.poll(() => primary.evaluate(element => getComputedStyle(element).transitionDuration.split(",").every(value => parseFloat(value) <= .00001))).toBe(true);
    await page.getByText("系统已开启减少动态效果").scrollIntoViewIfNeeded();
    await screenshot(page, `${device}-reduced`);
    await page.emulateMedia({ reducedMotion: "no-preference" });
    const trigger = page.getByRole("button", { name: "打开演示弹窗" });
    const originalOverflow = await page.evaluate(() => document.body.style.overflow);
    await trigger.click();
    const dialog = page.getByRole("dialog", { name: "给今天留一点好时光" });
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveAttribute("data-niu-theme", "brand");
    expect(await page.evaluate(() => document.body.style.overflow)).toBe("hidden");
    for (let count = 0; count < 8; count++) {
      await page.keyboard.press("Tab");
      expect(await dialog.evaluate(element => element.contains(document.activeElement))).toBe(true);
    }
    await page.screenshot({ path: `${output}/${device}-modal.png`, animations: "disabled" });
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(trigger).toBeFocused();
    expect(await page.evaluate(() => document.body.style.overflow)).toBe(originalOverflow);
    const tooltipTrigger = page.getByRole("button", { name: "查看材质说明" });
    if (touch) await tooltipTrigger.tap(); else await tooltipTrigger.focus();
    await expect(page.getByRole("tooltip")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("tooltip")).toHaveCount(0);
    await page.getByRole("button", { name: "显示演示通知" }).click();
    await expect(page.getByText("一份快乐，已收藏")).toBeVisible();
    await page.screenshot({ path: `${output}/${device}-notification.png`, animations: "disabled" });
    await expect(page.getByText("一份快乐，已收藏")).toHaveCount(0, { timeout: 5000 });
    await page.getByRole("button", { name: "收藏这份快乐" }).click();
    await expect(page.getByRole("button", { name: "已收藏", exact: true })).toHaveAttribute("aria-pressed", "true");
    await page.getByRole("button", { name: "今天也来挤一挤" }).click();
    await expect(page.getByRole("button", { name: "今天已来过" })).toBeDisabled();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    results.push({ device, width, touch, modes: true, materialDepths: true, formStatePreserved: true, keyboard: true, reducedMotion: true, modalFocusAndScroll: true, tooltip: true, toast: true, noOverflow: true });
    console.log(`${device}: all showroom interactions passed`);
    await context.close();
  }

  // Check real routes before and after a client-side visit to the showroom.
  // Native links are intercepted by Next's own router, so experiment styles can persist in the document.
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: "reduce" });
  const page = await context.newPage();
  track(page);
  await page.route("**/api/**", mock);
  const regression = [];
  for (const [name, path, selector] of [["home", "/", ".site-header"], ["account", "/account", ".account-panel"], ["map", "/map", ".niuzai-map-board"]]) {
    await page.goto(`${base}${path}`, { waitUntil: "networkidle", timeout: 120_000 });
    await loaded(page);
    await expect(page.locator(selector)).toBeVisible();
    await page.waitForTimeout(500);
    const before = await readStyles(page);
    const beforeImage = await page.locator(selector).screenshot({ path: `${output}/isolation-${name}-before.png`, animations: "disabled" });
    await page.goto(`${base}/design-lab/brand-v1`, { waitUntil: "networkidle" });
    await page.getByRole("link", { name: "回到三千牛棚首页" }).click();
    await page.waitForURL(`${base}/`);
    if (path !== "/") {
      // The known navigation links preserve the loaded document for a useful CSS-leak check.
      const href = path;
      if (path === "/map") {
        const menu = page.getByRole("button", { name: "互动", exact: true });
        await menu.hover();
        await expect(menu).toHaveAttribute("aria-expanded", "true");
      }
      const link = page.locator(`a[href="${href}"]`).first();
      if (await link.count()) await link.click();
      else await page.goto(`${base}${path}`, { waitUntil: "networkidle" });
      await page.waitForURL(`${base}${path}`);
    }
    await loaded(page);
    await page.mouse.move(0, 0);
    await page.waitForTimeout(500);
    expect(await readStyles(page)).toEqual(before);
    expect(await page.evaluate(() => getComputedStyle(document.body).getPropertyValue("--niu-cream").trim())).toBe("");
    const afterImage = await page.locator(selector).screenshot({ path: `${output}/isolation-${name}-after.png`, animations: "disabled" });
    const a = await sharp(beforeImage).ensureAlpha().raw().toBuffer();
    const b = await sharp(afterImage).ensureAlpha().raw().toBuffer();
    expect(a.length).toBe(b.length);
    let changed = 0;
    for (let index = 0; index < a.length; index += 4) if (Math.abs(a[index] - b[index]) + Math.abs(a[index + 1] - b[index + 1]) + Math.abs(a[index + 2] - b[index + 2]) > 30) changed++;
    const difference = changed / (a.length / 4);
    expect(difference).toBeLessThan(.005);
    regression.push({ page: path, styleEqual: true, region: selector, changedPixelRatio: difference });
    console.log(`${name}: style and screenshot isolation passed`);
  }
  await context.close();
  expect(requests).toEqual([]);
  expect(errors).toEqual([]);
  expect(hydration).toEqual([]);
  const result = { results, regression, errors, hydration, apiRequestsFromShowroom: requests };
  await writeFile(`${output}/results.json`, JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result, null, 2));
} finally { await browser.close(); }
