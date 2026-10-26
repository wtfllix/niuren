import { chromium, expect } from "@playwright/test";
import { mkdir } from "node:fs/promises";

const baseURL = process.env.MERGE_CALF_UI_URL || "http://127.0.0.1:3000";
const artifacts = "artifacts/merge-calf-desktop";
await mkdir(artifacts, { recursive: true });
const browser = await chromium.launch();
const report = [];
try {
  for (const viewport of [{ width: 390, height: 844 }, { width: 320, height: 568 }, { width: 844, height: 390 }]) {
    const context = await browser.newContext({ viewport, hasTouch: true });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (error) => { if (!/music\.163\.com|Blocked a frame|play\(\) failed|autoplay/.test(error.message)) errors.push(error.message); });
    await page.goto(`${baseURL}/games/merge-calf`);
    await page.getByRole("dialog", { name: "先玩个明白", exact: true }).getByRole("button", { name: "先看看", exact: true }).click();
    await page.getByRole("button", { name: "开始游戏", exact: true }).waitFor();
    const data = await page.evaluate(() => {
      const box = (selector) => {
        const element = document.querySelector(selector);
        if (!element) return null;
        const r = element.getBoundingClientRect();
        return { x: +r.x.toFixed(1), y: +r.y.toFixed(1), w: +r.width.toFixed(1), h: +r.height.toFixed(1), bottom: +r.bottom.toFixed(1), right: +r.right.toFixed(1) };
      };
      return {
        scrollW: document.documentElement.scrollWidth, innerW: innerWidth,
        scrollH: document.documentElement.scrollHeight, innerH: innerHeight,
        canvas: box('[data-testid="calf-board"]'),
        bottom: box('footer[class*="bottomBar"]'),
        shell: box('div[class*="__shell"]'),
      };
    });
    expect(data.scrollW).toBeLessThanOrEqual(viewport.width);
    expect(data.canvas).not.toBeNull();
    expect(data.canvas.w / data.canvas.h).toBeCloseTo(2 / 3, 2);
    expect(data.canvas.x).toBeGreaterThanOrEqual(0);
    expect(data.canvas.right).toBeLessThanOrEqual(viewport.width);
    expect(data.canvas.bottom).toBeLessThanOrEqual(viewport.height);
    expect(data.bottom.bottom).toBeLessThanOrEqual(viewport.height);
    expect(errors).toEqual([]);
    await page.screenshot({ path: `${artifacts}/mobile-${viewport.width}x${viewport.height}.png` });

    if (viewport.width === 390) {
      await page.getByRole("button", { name: "音乐", exact: true }).click();
      const panel = page.locator('[aria-label="音乐播放器"]');
      await expect(panel).toBeVisible();
      // The player defaults to the local ambient playlist; NetEase only mounts once selected.
      await panel.getByRole("button", { name: "网易云", exact: true }).click();
      const iframe = page.locator('iframe[title="网易云音乐播放器"]');
      await expect(iframe).toBeVisible();
      const frameBox = await iframe.boundingBox();
      expect(frameBox.width / frameBox.height).toBeCloseTo(330 / 450, 1);
      expect(frameBox.width).toBeGreaterThan(250);
      await page.screenshot({ path: `${artifacts}/mobile-390-music.png` });
      await page.getByRole("button", { name: "关闭音乐播放器" }).click();
      await expect(panel).toBeHidden();
    }
    report.push({ viewport, canvas: data.canvas, bottom: data.bottom, errors });
    await context.close();
  }
  console.log(JSON.stringify({ report }, null, 2));
} finally {
  await browser.close();
}
