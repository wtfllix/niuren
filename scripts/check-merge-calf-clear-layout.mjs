import { chromium, expect } from "@playwright/test";
import { mkdir } from "node:fs/promises";
const baseURL = process.env.MERGE_CALF_UI_URL || "http://127.0.0.1:3000";
const artifacts = process.env.MERGE_CALF_ARTIFACTS || "artifacts/merge-calf-bomb/layout";
await mkdir(artifacts, { recursive: true });
const browser = await chromium.launch(); const report = [];
try {
  for (const viewport of [{ width: 320, height: 568 }, { width: 844, height: 390 }, { width: 1440, height: 1000 }, { width: 390, height: 844 }]) {
    const context = await browser.newContext({ viewport, deviceScaleFactor: viewport.width === 390 ? 2 : 1, hasTouch: true });
    const page = await context.newPage(); const errors = [];
    page.on("pageerror", error => { if (!/music\.163\.com|Blocked a frame/.test(error.message)) errors.push(error.message); });
    await page.goto(`${baseURL}/games/merge-calf`);
    await page.getByRole("dialog", { name: "先玩个明白", exact: true }).getByRole("button", { name: "先看看", exact: true }).click();
    await page.getByRole("button", { name: "开始游戏", exact: true }).waitFor();
    await page.clock.install(); await page.getByRole("button", { name: "开始游戏", exact: true }).click();
    const button = page.getByTestId("calf-clear-button"), canvas = page.locator('[data-testid="calf-board"]');
    const box = await canvas.boundingBox();
    for (let i = 0; i < 14; i++) {
      await canvas.click({ position: { x: box.width * (.15 + .7 * ((i * 73) % 101) / 100), y: Math.min(80, box.height / 3) }, force: true });
      await page.clock.runFor(650);
    }
    const before = Number(await page.getByTestId("calf-score").textContent());
    const queue = [await canvas.getAttribute("data-current"), await canvas.getAttribute("data-next")];
    await button.click(); await expect(button).toContainText("炸弹已就绪");
    await expect(page.getByTestId("clear-aim-layer")).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const boxes = await page.evaluate(() => {
      const rect = selector => { const b = document.querySelector(selector).getBoundingClientRect(); return { left: b.left, right: b.right, top: b.top, bottom: b.bottom }; };
      return { score: rect('[aria-label="本局信息"] > div:first-child'), tool: rect('[data-testid="calf-clear-button"]'), preview: rect('[aria-label="本局信息"] > div:last-child') };
    });
    expect(boxes.score.right).toBeLessThanOrEqual(boxes.preview.left + 1);
    expect(boxes.tool.left).toBeGreaterThanOrEqual(0);
    expect(boxes.tool.right).toBeLessThanOrEqual(viewport.width);
    await page.screenshot({ path: `${artifacts}/armed-${viewport.width}.png` });
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height * .2);
    await page.clock.runFor(20); await expect(canvas).toHaveAttribute("data-bomb", "flying");
    await page.clock.runFor(3500); await expect(canvas).toHaveAttribute("data-bomb", "idle");
    await expect(canvas).toHaveAttribute("data-bomb-uses", "1");
    expect([await canvas.getAttribute("data-current"), await canvas.getAttribute("data-next")]).toEqual(queue);
    const after = Number(await page.getByTestId("calf-score").textContent()); expect(after).toBeGreaterThan(before);
    if (viewport.width === 390) expect(await page.evaluate(() => devicePixelRatio)).toBe(2);
    expect(errors).toEqual([]); report.push({ viewport, before, after, boxes, errors }); await context.close();
  }
  console.log(JSON.stringify({ report, artifacts }, null, 2));
} finally { await browser.close(); }
