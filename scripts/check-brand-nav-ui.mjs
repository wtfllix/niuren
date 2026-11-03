import { chromium, expect } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";

const base = process.env.DESIGN_LAB_URL || "http://127.0.0.1:3000";
const phase = process.env.NAV_REVIEW_PHASE || "after";
const output = "artifacts/brand-nav";
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ headless: true });
const results = [], errors = [], hydration = [], api = [];
async function style(button) {
  return button.evaluate(element => {
    const s = getComputedStyle(element), b = element.getBoundingClientRect();
    return { width: b.width, height: b.height, x: b.x, y: b.y, padding: s.paddingInline, outline: s.outlineStyle, outlineWidth: s.outlineWidth, outlineColor: s.outlineColor, shadow: s.boxShadow, border: s.border, fill: s.backgroundImage, material: element.dataset.material, depth: s.getPropertyValue("--niu-depth").trim(), focusVisible: element.matches(":focus-visible"), hover: element.matches(":hover"), pressed: element.matches(":active"), translateY: new DOMMatrix(s.transform).m42, beforeBorder: getComputedStyle(element, "::before").border, afterBorder: getComputedStyle(element, "::after").border };
  });
}
async function navShot(page, name) {
  const nav = page.getByRole("navigation", { name: "牛棚体验导航" });
  await nav.scrollIntoViewIfNeeded();
  const rect = await nav.boundingBox();
  await page.screenshot({ path: `${output}/${name}.png`, clip: { x: Math.max(0, rect.x - 8), y: Math.max(0, rect.y - 8), width: rect.width + 16, height: rect.height + 16 }, animations: "disabled" });
}
try {
  for (const width of [1440, 1024, 768, 390, 320]) {
    const context = await browser.newContext({ viewport: { width, height: 1000 }, isMobile: width < 600, hasTouch: width < 600 });
    const page = await context.newPage();
    page.on("pageerror", error => errors.push(error.message));
    page.on("console", message => { if (message.type() === "error" && /hydration|hydrated but|didn't match/i.test(message.text())) hydration.push(message.text()); });
    page.on("request", request => { if (new URL(request.url()).pathname.startsWith("/api/")) api.push(request.url()); });
    await page.route("**/api/**", route => route.abort());
    await page.goto(`${base}/design-lab/brand-v1#day-experience`, { waitUntil: "networkidle", timeout: 120_000 });
    await expect(page.locator("[data-niu-font-state]")).toHaveAttribute("data-niu-font-state", "loaded");
    await page.addStyleTag({ content: "nextjs-portal{display:none!important}" });
    const nav = page.getByRole("navigation", { name: "牛棚体验导航" });
    const home = nav.getByRole("button", { name: "首页", exact: true });
    await home.click(); await page.mouse.move(0, 0); await page.waitForTimeout(250);
    const active = await style(home);
    await navShot(page, `${width}-${phase}-active`);
    const defaultButton = nav.getByRole("button", { name: "弹幕", exact: true });
    const normal = await style(defaultButton);
    const layout = await nav.evaluate(element => Array.from(element.querySelectorAll(':scope > button, :scope > div > button')).filter(button => button.getAttribute("aria-haspopup") || button.parentElement === element).map(button => {
      const s = getComputedStyle(button), b = button.getBoundingClientRect();
      return { label: button.getAttribute("aria-label") || button.textContent.trim(), width: b.width, height: b.height, whiteSpace: s.whiteSpace, x: b.x, right: b.right, top: b.top };
    }));
    await page.keyboard.press("Tab"); await home.focus();
    const focused = await style(home);
    await navShot(page, `${width}-${phase}-active-focus`);
    if (phase === "before") { results.push({ width, active, normal, focused, layout }); await context.close(); continue; }
    expect(active.outline).toBe("none"); expect(active.focusVisible).toBe(false); expect(active.material).toBe("forest");
    expect(focused.focusVisible).toBe(true); expect(focused.outline).toBe("solid"); expect(parseFloat(focused.outlineWidth)).toBeGreaterThanOrEqual(3);
    expect(focused.outlineColor).not.toBe("rgb(244, 173, 67)");
    expect(layout.every(button => button.height === 44 && button.width >= 44 && button.x >= 0 && button.right <= width)).toBe(true);
    expect(new Set(layout.map(button => Math.round(button.width))).size).toBeGreaterThan(1);
    expect(layout.every(button => button.whiteSpace === "nowrap")).toBe(true);
    const avatar = nav.getByRole("button", { name: "查看模拟用户小花园住客" });
    expect((await style(avatar)).width).toBe(44);
    let focusedHover;
    if (width >= 768) {
      await home.hover();
      await expect.poll(() => home.evaluate(element => new DOMMatrix(getComputedStyle(element).transform).m42)).toBeCloseTo(-1, 2);
      focusedHover = await style(home);
      expect(focusedHover.focusVisible).toBe(true); expect(focusedHover.hover).toBe(true);
      expect(focusedHover.outlineColor).toBe(focused.outlineColor);
      await navShot(page, `${width}-after-active-focus-hover`);
    }
    const focusKeys = [];
    for (const name of ["弹幕", "工具", "首页"]) {
      const button = nav.getByRole("button", { name, exact: true });
      await button.focus(); await page.keyboard.press("Enter");
      await expect(button).toHaveAttribute("aria-current", "page");
      expect((await style(button)).material).toBe("forest"); focusKeys.push(name);
    }
    if (width >= 768) {
      await page.mouse.click(0, 0); await home.hover();
      await expect.poll(() => home.evaluate(element => new DOMMatrix(getComputedStyle(element).transform).m42)).toBeCloseTo(-1, 2);
      await navShot(page, `${width}-after-active-hover`);
      await home.hover(); await page.mouse.down();
      await expect.poll(() => home.evaluate(element => new DOMMatrix(getComputedStyle(element).transform).m42)).toBeCloseTo(1, 2);
      await navShot(page, `${width}-after-pressed`); await page.mouse.up();
      await defaultButton.hover();
      await expect.poll(() => defaultButton.evaluate(element => new DOMMatrix(getComputedStyle(element).transform).m42)).toBeCloseTo(-1, 2);
      await navShot(page, `${width}-after-default-hover`);
    }
    const trigger = nav.getByRole("button", { name: "互动", exact: true });
    await trigger.focus(); await page.keyboard.press("ArrowDown");
    const menu = page.getByRole("menu", { name: "互动体验菜单" });
    await expect(menu.getByRole("menuitemradio", { name: "牛棚日常" })).toBeFocused();
    const popup = page.locator('[data-day-popup="互动"]');
    await expect.poll(() => popup.evaluate(element => {
      const rect = element.getBoundingClientRect(); return rect.top >= 0 && rect.bottom <= innerHeight + .1;
    })).toBe(true);
    const popupBox = await popup.boundingBox();
    expect(popupBox.y).toBeGreaterThanOrEqual(0); expect(popupBox.y + popupBox.height).toBeLessThanOrEqual(1000.1);
    expect(popupBox.x).toBeGreaterThanOrEqual(0); expect(popupBox.x + popupBox.width).toBeLessThanOrEqual(width + .1);
    expect(await menu.evaluate(element => { const r = element.getBoundingClientRect(); const top = Math.max(0, r.top + 5), left = r.left + r.width / 2; return element.contains(document.elementFromPoint(left, top)); })).toBe(true);
    await page.screenshot({ path: `${output}/${width}-after-dropdown.png`, animations: "disabled" });
    const placement = await popup.evaluate(element => getComputedStyle(element).position);
    expect(placement).toBe(width <= 760 ? "fixed" : "absolute");
    if (width <= 760) {
      expect(await page.evaluate(() => document.body.style.overflow)).toBe("hidden");
      await page.getByRole("button", { name: "关闭互动体验菜单" }).click(); await expect(menu).toHaveCount(0); await expect(trigger).toBeFocused();
      expect(await page.evaluate(() => document.body.style.overflow)).toBe("");
      await trigger.click(); await page.getByRole("button", { name: "收起互动体验菜单" }).click(); await expect(menu).toHaveCount(0); await expect(trigger).toBeFocused();
    } else { await page.keyboard.press("Escape"); await expect(trigger).toBeFocused(); }
    await trigger.focus(); await page.keyboard.press("ArrowDown"); await page.keyboard.press("Tab");
    await expect(defaultButton).toBeFocused(); await expect(menu).toHaveCount(0);
    await page.getByRole("switch", { name: "减少动画", exact: true }).check(); await home.hover();
    expect((await style(home)).translateY).toBe(0);
    await trigger.click(); expect(await popup.evaluate(element => getComputedStyle(element).animationName)).toBe("none"); await page.keyboard.press("Escape");
    await page.getByRole("switch", { name: "减少动画", exact: true }).uncheck(); await page.emulateMedia({ reducedMotion: "reduce" });
    await trigger.click(); expect(await popup.evaluate(element => getComputedStyle(element).animationName)).toBe("none"); await page.keyboard.press("Escape");
    const disabled = page.getByRole("button", { name: "查看签到提示", exact: true }); await expect(disabled).toBeDisabled();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    results.push({ width, active, normal, focused, focusedHover, layout, focusKeys, popupBox, placement, disabledNav: "not applicable: no disabled navigation entries", hoverPressed: width >= 768, keyboard: true, reducedMotion: true, overflow: false });
    console.log(`${width}: navigation states, focus, menu placement and layout passed`);
    await context.close();
  }
  expect(errors).toEqual([]); expect(hydration).toEqual([]); expect(api).toEqual([]);
  await writeFile(`${output}/${phase}-results.json`, JSON.stringify({ phase, results, errors, hydration, api }, null, 2));
} finally { await browser.close(); }
