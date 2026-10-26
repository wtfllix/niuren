import { chromium, expect } from "@playwright/test";
import { mkdir } from "node:fs/promises";

const baseURL = process.env.MERGE_CALF_UI_URL || "http://127.0.0.1:3000";
const artifacts = "artifacts/merge-calf-desktop";
await mkdir(artifacts, { recursive: true });
const browser = await chromium.launch();
const report = [];
try {
  for (const viewport of [{ width: 1920, height: 1080 }, { width: 1920, height: 900 }, { width: 1536, height: 864 }, { width: 1280, height: 720 }]) {
    const context = await browser.newContext({ viewport });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (error) => { if (!/music\.163\.com|Blocked a frame|play\(\) failed|autoplay/.test(error.message)) errors.push(error.message); });
    await page.goto(`${baseURL}/games/merge-calf`);
    await page.getByRole("dialog", { name: "先玩个明白", exact: true }).getByRole("button", { name: "先看看", exact: true }).click();
    await page.getByRole("button", { name: "开始游戏", exact: true }).waitFor();
    // The leaderboard resolves asynchronously; wait for its first paint before measuring.
    await expect(page.getByTestId("calf-leaderboard")).not.toContainText("正在读取榜单", { timeout: 15_000 });
    const data = await page.evaluate(() => {
      const box = (selector) => {
        const element = document.querySelector(selector);
        if (!element) return null;
        const r = element.getBoundingClientRect();
        return { x: +r.x.toFixed(1), y: +r.y.toFixed(1), w: +r.width.toFixed(1), h: +r.height.toFixed(1), bottom: +r.bottom.toFixed(1), right: +r.right.toFixed(1) };
      };
      const canvas = document.querySelector('[data-testid="calf-board"]');
      const gameColumn = canvas?.closest('[class*="gameColumn"]');
      const gameBox = gameColumn?.getBoundingClientRect();
      return {
        scrollW: document.documentElement.scrollWidth, innerW: innerWidth,
        scrollH: document.documentElement.scrollHeight, innerH: innerHeight,
        shell: box('div[class*="__shell"]'),
        shellStyle: (() => { const element = document.querySelector('div[class*="__shell"]'); if (!element) return null; const style = getComputedStyle(element); return { border: style.borderTopWidth, background: style.backgroundColor, shadow: style.boxShadow }; })(),
        ranking: box('[aria-label="排行榜"]'),
        evolution: box('[aria-label="牛崽进化图鉴"]'),
        music: box('[aria-label="音乐播放器"]'),
        canvas: box('[data-testid="calf-board"]'),
        bottom: box('footer[class*="bottomBar"]'),
        iframe: box('iframe[title="网易云音乐播放器"]'),
        combo: box('[data-testid="calf-combo-overlay"]'),
        gameColumn: gameBox ? { x: +gameBox.x.toFixed(1), y: +gameBox.y.toFixed(1), w: +gameBox.width.toFixed(1), h: +gameBox.height.toFixed(1), right: +gameBox.right.toFixed(1), bottom: +gameBox.bottom.toFixed(1) } : null,
        text: document.body.innerText,
        musicContent: box('[aria-label="音乐播放器"] [role="tabpanel"]'),
      };
    });
    expect(data.scrollW).toBeLessThanOrEqual(viewport.width);
    expect(data.scrollH).toBeLessThanOrEqual(viewport.height);
    expect(data.shell).not.toBeNull();
    expect(data.shell.x).toBeGreaterThanOrEqual(6);
    expect(data.shell.y).toBeGreaterThanOrEqual(6);
    expect(data.shell.bottom).toBeLessThanOrEqual(viewport.height - 6);
    expect(data.shell.w).toBeGreaterThanOrEqual(980);
    expect(data.shell.w).toBeLessThanOrEqual(1010);
    expect(data.ranking.w).toBeGreaterThanOrEqual(218);
    expect(data.ranking.w).toBeLessThanOrEqual(222);
    expect(data.music.w).toBeGreaterThanOrEqual(354);
    expect(data.music.w).toBeLessThanOrEqual(358);
    expect(data.gameColumn.w).toBeGreaterThanOrEqual(348);
    expect(data.gameColumn.w).toBeLessThanOrEqual(360);
    expect(data.ranking.right + 16).toBeCloseTo(data.gameColumn.x, 0);
    expect(data.gameColumn.right + 16).toBeCloseTo(data.music.x, 0);
    expect(data.evolution.x).toBeCloseTo(data.ranking.x, 0);
    expect(data.evolution.w).toBeGreaterThanOrEqual(218);
    expect(data.evolution.w).toBeLessThanOrEqual(222);
    expect(data.shellStyle.border).toBe("0px");
    expect(data.shellStyle.background).toBe("rgba(0, 0, 0, 0)");
    expect(data.shellStyle.shadow).toBe("none");
    expect(data.canvas.w / data.canvas.h).toBeCloseTo(2 / 3, 2);
    expect(data.canvas.bottom).toBeLessThan(data.bottom.y + 1);
    expect(data.ranking.h).toBeGreaterThanOrEqual(280);
    expect(data.ranking.h).toBeLessThanOrEqual(360);
    expect(data.evolution.h).toBeLessThanOrEqual(340);
    expect(data.music.h).toBeLessThanOrEqual(600);
    expect(data.iframe).toBeNull();
    expect(data.combo.w).toBe(viewport.width);
    expect(data.combo.h).toBeCloseTo(viewport.height, 0);
    for (const removed of ["牛崽玩具箱", "排行榜筹备中", "真实成绩榜单", "由网易云提供播放", "若无声音", "下次投放炸弹", "再点切回牛崽", "游戏音乐待配置", "碰一碰，就长大"]) {
      expect(data.text).not.toContain(removed);
    }
    expect(/排行榜暂未开放|还没有人上榜|最高 Lv\.\d/.test(data.text)).toBe(true);
    expect(data.text).toContain("网易云");
    expect(data.text).toContain("氛围音乐");
    expect(data.text).toContain("本局得分");
    expect(data.text).toContain("下一只");
    await expect(page.getByTestId("calf-next-level")).toHaveText(/^Lv\.[1-9]/);
    const ambient = page.getByRole("button", { name: "氛围音乐", exact: true });
    const netease = page.getByRole("button", { name: "网易云", exact: true });
    await expect(ambient).toHaveAttribute("aria-pressed", "true");
    await expect(netease).toHaveAttribute("aria-pressed", "false");
    await netease.click();
    await expect(netease).toHaveAttribute("aria-pressed", "true");
    const iframe = page.locator('iframe[title="网易云音乐播放器"]');
    await expect(iframe).toHaveCount(1);
    await expect(iframe).toHaveAttribute("src", /auto=0/);
    const iframeBox = await iframe.boundingBox();
    expect(iframeBox.width).toBe(330);
    expect(iframeBox.height).toBe(450);
    await ambient.click();
    await expect(ambient).toHaveAttribute("aria-pressed", "true");
    await expect(iframe).toHaveCount(0);
    const nowPlayingArt = page.getByRole("img", { name: /牛崽吃西瓜循环动画/ });
    await expect(nowPlayingArt).toBeVisible();
    expect(await nowPlayingArt.evaluate((image) => [image.naturalWidth, image.naturalHeight])).toEqual([335, 305]);
    const nowPlayingBox = await nowPlayingArt.boundingBox();
    expect(nowPlayingBox.width).toBeGreaterThan(100);
    expect(nowPlayingBox.width).toBeLessThanOrEqual(200);
    expect(nowPlayingBox.height).toBeLessThan(nowPlayingBox.width);
    expect(errors).toEqual([]);
    await page.screenshot({ path: `${artifacts}/${viewport.width}x${viewport.height}.png` });
    report.push({ viewport, shell: data.shell, shellStyle: data.shellStyle, columns: { ranking: data.ranking.w, game: data.gameColumn.w, right: data.music.w }, canvas: data.canvas, panels: { ranking: data.ranking.h, evolution: data.evolution.h, music: data.music.h }, errors });
    await context.close();
  }
  console.log(JSON.stringify({ report }, null, 2));
} finally {
  await browser.close();
}
