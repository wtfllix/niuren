import { chromium, expect } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";

const base = process.env.DESIGN_LAB_URL || "http://127.0.0.1:3000";
const output = "artifacts/design-lab";
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ headless: true });
const errors = [];
const apiRequests = [];
const results = [];
try {
  for (const [device, width, height] of [["desktop", 1440, 1080], ["mobile", 390, 844], ["small-mobile", 320, 740]]) {
    const context = await browser.newContext({ viewport: { width, height }, reducedMotion: "no-preference" });
    const page = await context.newPage();
    page.setDefaultTimeout(10_000);
    page.on("pageerror", error => errors.push(error.message));
    page.on("request", request => { if (new URL(request.url()).pathname.startsWith("/api/")) apiRequests.push(`${request.method()} ${request.url()}`); });
    await page.goto(`${base}/design-lab`, { waitUntil: "networkidle", timeout: 120_000 });
    console.log(`${device}: page loaded`);
    await page.evaluate(async () => { await document.fonts.ready; });
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.locator("svg[data-lab-sketch] > g")).toHaveCount(3); // Rough.js replaced the curve, orbit, and V2 leaf fallbacks.
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(await page.locator("img").evaluateAll(images => images.every(image => image.complete && image.naturalWidth > 0))).toBe(true);
    await page.addStyleTag({ content: "nextjs-portal{display:none!important}" });
    await page.screenshot({ path: `${output}/${device}-motion.png`, fullPage: true });
    console.log(`${device}: initial screenshot saved`);
    const button = page.getByRole("button", { name: "逛逛牛棚" }).nth(2);
    await button.focus();
    expect(await button.evaluate(el => getComputedStyle(el).outlineStyle)).toBe("solid");
    await page.keyboard.press("Enter");
    await expect(page.getByRole("status").first()).toContainText("轻实体");
    if (device === "desktop") {
      await button.hover();
      await page.waitForTimeout(250);
      expect(await button.evaluate(el => getComputedStyle(el).transform)).not.toBe("none");
      await page.screenshot({ path: `${output}/desktop-hover.png`, fullPage: true });
      await page.mouse.down();
      await page.waitForTimeout(250);
      await page.screenshot({ path: `${output}/desktop-pressed.png`, fullPage: true });
      await page.mouse.up();
    }
    await page.getByRole("checkbox", { name: "减少动画" }).check();
    await button.hover();
    expect(await button.evaluate(el => getComputedStyle(el).transform)).toBe("none");
    expect(await button.evaluate(el => getComputedStyle(el).transitionDuration)).toBe("0s");
    await page.screenshot({ path: `${output}/${device}-reduced-manual.png`, fullPage: true });
    await page.getByRole("checkbox", { name: "减少动画" }).uncheck();
    await page.emulateMedia({ reducedMotion: "reduce" });
    await expect(page.getByText("已遵循系统的减少动态效果设置")).toBeVisible();
    await button.hover();
    expect(await button.evaluate(el => getComputedStyle(el).transform)).toBe("none");
    expect(await button.evaluate(el => getComputedStyle(el).transitionDuration)).toBe("0s");
    await page.screenshot({ path: `${output}/${device}-reduced-system.png`, fullPage: true });
    await page.getByRole("button", { name: "今日打卡" }).click();
    await expect(page.getByRole("button", { name: "今日已打卡" })).toBeDisabled();
    await expect(page.getByText("演示打卡成功！这份快乐仅保留在本页。")).toBeVisible();
    await page.getByRole("button", { name: "重置演示" }).click();
    await expect(page.getByRole("button", { name: "今日打卡" })).toBeEnabled();
    await page.getByRole("button", { name: "播放媒体演示" }).click();
    await expect(page.getByRole("button", { name: "暂停媒体演示" })).toHaveAttribute("aria-pressed", "true");
    await page.getByRole("button", { name: "暂停媒体演示" }).click();
    await page.locator(".directory-card").last().click();
    expect(new URL(page.url()).pathname).toBe("/design-lab");
    results.push({ device, width, overflow: false, roughSVG: true, keyboard: true, manualReduced: true, systemReduced: true, mockCheckin: true, mockMedia: true });
    await context.close();
  }
  expect(errors).toEqual([]);
  expect(apiRequests).toEqual([]);
  await writeFile(`${output}/results.json`, JSON.stringify({ results, errors, apiRequests }, null, 2));
  console.log(JSON.stringify({ results, errors, apiRequests }, null, 2));
} finally {
  await browser.close();
}
