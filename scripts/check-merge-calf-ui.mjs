import { chromium, expect } from "@playwright/test";
import { mkdir } from "node:fs/promises";

const baseURL = process.env.MERGE_CALF_UI_URL || "http://127.0.0.1:4189";
const artifacts = "/tmp/niuren-merge-calf-toybox";
await mkdir(artifacts, { recursive: true });
const browser = await chromium.launch({ headless: true });
const reports = [];
try {
  for (const viewport of [{ width: 1440, height: 1000 }, { width: 390, height: 844 }, { width: 320, height: 568 }, { width: 844, height: 390 }]) {
    const page = await browser.newPage({ viewport, hasTouch: viewport.width < 900 });
    const errors = [], writes = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("request", (request) => { if (!["GET", "HEAD"].includes(request.method())) writes.push(new URL(request.url()).pathname); });
    // Only stabilize the seed; no test interface is added to the real game.
    await page.addInitScript(() => {
      const original = crypto.getRandomValues.bind(crypto);
      crypto.getRandomValues = (array) => array instanceof Uint32Array && array.length === 4 ? array.fill(123) : original(array);
    });
    await page.goto(`${baseURL}/games/merge-calf`);
    const intro = page.getByRole("dialog", { name: "先玩个明白", exact: true });
    await expect(intro).toContainText("投下牛崽，让相同等级相遇");
    await expect(intro.getByRole("button", { name: "开始游戏", exact: true })).toBeVisible();
    const introBox = await intro.boundingBox();
    expect(introBox.x).toBeGreaterThanOrEqual(0);
    expect(introBox.y).toBeGreaterThanOrEqual(0);
    expect(introBox.x + introBox.width).toBeLessThanOrEqual(viewport.width);
    expect(introBox.y + introBox.height).toBeLessThanOrEqual(viewport.height);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: `${artifacts}/${viewport.width}-intro.png`, fullPage: true });
    await intro.getByRole("button", { name: "先看看", exact: true }).click();
    await page.getByRole("button", { name: "开始游戏", exact: true }).waitFor();
    await expect(page.locator(".site-header, .site-footer, .music-player, .site-doodles")).toHaveCount(0);
    await expect(page.getByText("本机最佳", { exact: true })).toHaveCount(0);
    expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe("rgb(237, 246, 243)");
    const sitePaper = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--paper").trim());
    const board = page.locator('[data-testid="calf-board"]');
    const box = await board.boundingBox();
    expect(Math.abs(box.height / box.width - 1.5)).toBeLessThan(.02);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    if (viewport.height >= 568) {
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
      const rulesBox = await page.getByRole("button", { name: "规则", exact: true }).boundingBox();
      expect(rulesBox.y + rulesBox.height).toBeLessThanOrEqual(viewport.height);
    }
    await page.screenshot({ path: `${artifacts}/${viewport.width}-ready.png`, fullPage: true });
    await page.clock.install();
    await page.evaluate(() => {
      window.__calfRaf = new Set();
      const request = window.requestAnimationFrame.bind(window), cancel = window.cancelAnimationFrame.bind(window);
      // The first callback belongs to the newly started game. Track its source
      // across restarts, excluding the home page's unrelated animation loops.
      let loopSource;
      window.requestAnimationFrame = (fn) => {
        loopSource ??= fn.toString();
        const owned = fn.toString() === loopSource;
        let id;
        id = request((time) => { if (owned) window.__calfRaf.delete(id); fn(time); });
        if (owned) window.__calfRaf.add(id);
        return id;
      };
      window.cancelAnimationFrame = (id) => { window.__calfRaf.delete(id); cancel(id); };
    });
    const baselineWrites = writes.length;
    await page.getByRole("button", { name: "开始游戏", exact: true }).click();
    // Pointer cancellation must not become a release/drop.
    await page.mouse.move(box.x + 30, box.y + 80);
    await page.mouse.down();
    await board.dispatchEvent("pointercancel", { pointerId: 1, pointerType: "mouse" });
    await page.mouse.up();
    await page.clock.runFor(600);
    await page.getByRole("button", { name: "暂停", exact: true }).click();
    await expect(page.getByRole("button", { name: "继续游戏", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "退出本局", exact: true }).click();
    const exitDialog = page.getByRole("alertdialog");
    await expect(exitDialog).toContainText("当前是 0 分，不会上传成绩");
    await exitDialog.getByRole("button", { name: "取消，继续游戏", exact: true }).click();
    await expect(page.getByRole("button", { name: "继续游戏", exact: true })).toBeVisible();
    await page.clock.runFor(5000);
    expect(await page.evaluate(() => window.__calfRaf.size)).toBe(0);
    await page.getByRole("button", { name: "继续游戏", exact: true }).click();
    await board.click({ position: { x: box.width / 2, y: 80 } });
    await page.clock.runFor(600);
    const scoreBeforeRules = await page.locator('[data-testid="calf-score"]').textContent();
    await page.getByRole("button", { name: "规则", exact: true }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    const frozenBoard = await board.evaluate((element) => element.toDataURL());
    await page.clock.runFor(5000);
    expect(await board.evaluate((element) => element.toDataURL())).toBe(frozenBoard);
    expect(await page.evaluate(() => window.__calfRaf.size)).toBe(0);
    await page.screenshot({ path: `${artifacts}/${viewport.width}-rules.png` });
    await page.getByRole("button", { name: "知道了", exact: true }).click();
    await expect(page.getByRole("button", { name: "继续游戏", exact: true })).toBeVisible();
    expect(await page.locator('[data-testid="calf-score"]').textContent()).toBe(scoreBeforeRules);
    expect(await board.evaluate((element) => element.toDataURL())).toBe(frozenBoard);
    await page.screenshot({ path: `${artifacts}/${viewport.width}-paused.png` });
    await page.getByRole("button", { name: "继续游戏", exact: true }).click();
    await page.evaluate(() => window.dispatchEvent(new Event("blur")));
    await expect(page.getByRole("button", { name: "继续游戏", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "继续游戏", exact: true }).click();
    let drops = 0, merged = false;
    for (; drops < 650; drops++) {
      if (await page.getByText("牛棚装满啦", { exact: true }).count()) break;
      await board.click({ position: { x: box.width * (.05 + .9 * ((drops * 73) % 101) / 100), y: Math.min(100, box.height / 2) }, force: true });
      await page.clock.runFor(650);
      merged ||= Number(await page.locator('[data-testid="calf-score"]').textContent()) > 0;
      if (drops === 12) await page.screenshot({ path: `${artifacts}/${viewport.width}-playing.png` });
      if (drops % 100 === 0) console.log(`viewport ${viewport.width}: ${drops} drops`);
    }
    await page.clock.runFor(3000);
    expect(merged).toBe(true);
    await expect(page.getByText("牛棚装满啦", { exact: true })).toBeVisible();
    await page.screenshot({ path: `${artifacts}/${viewport.width}-ended.png`, fullPage: true });
    await page.getByRole("button", { name: "再来一局", exact: true }).click();
    await page.waitForFunction(() => !document.querySelector('[aria-label="本局结束"]'));
    expect(await page.locator('[data-testid="calf-score"]').textContent()).toBe("0");
    for (let i = 0; i < 3; i++) {
      await page.getByRole("button", { name: "暂停", exact: true }).click();
      await page.getByRole("button", { name: "重新开始", exact: true }).click();
      await page.getByRole("button", { name: "暂停", exact: true }).waitFor({ state: "visible" });
      await page.clock.runFor(40);
      expect(await page.evaluate(() => window.__calfRaf.size)).toBe(1);
    }
    expect(writes.slice(baselineWrites).filter(path => path !== "/api/v1/merge-calf/scores")).toEqual([]);
    await page.getByRole("link", { name: "返回网站", exact: true }).click();
    await page.locator(".site-header").waitFor();
    await page.clock.runFor(100);
    expect(await page.evaluate(() => window.__calfRaf.size)).toBe(0);
    await expect(page.locator(".site-footer")).toHaveCount(1);
    expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).not.toBe("rgb(237, 246, 243)");
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--paper").trim())).toBe(sitePaper);
    expect(errors).toEqual([]);
    reports.push({ viewport, dropsUntilFailure: drops, merged, errors, shellRestored: true });
    console.log(`viewport ${viewport.width} passed`);
    await page.close();
  }
  console.log(JSON.stringify({ reports, artifacts }, null, 2));
} finally { await browser.close(); }
