import { chromium, expect } from "@playwright/test";
import { mkdir } from "node:fs/promises";

const baseURL = process.env.MERGE_CALF_UI_URL || "http://127.0.0.1:5055";
const artifacts = "artifacts/merge-calf-combo";
await mkdir(artifacts, { recursive: true });

function instrument(page) {
  return page.addInitScript(() => {
    const originalRandom = crypto.getRandomValues.bind(crypto);
    crypto.getRandomValues = (array) => array instanceof Uint32Array && array.length === 4 ? array.fill(123) : originalRandom(array);
    window.__calfTexts = [];
    window.__calfSprites = [];
    window.__calfCombos = [];
    window.__calfBoxes = [];
    window.__calfPending = null;
    let comboBox = null;
    let comboSeq = null;
    const originalText = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function (text, ...rest) {
      if (typeof text === "string" && text.startsWith("连击 ×")) window.__calfTexts.push(text);
      return originalText.call(this, text, ...rest);
    };
    const originalDraw = CanvasRenderingContext2D.prototype.drawImage;
    CanvasRenderingContext2D.prototype.drawImage = function (image, ...rest) {
      const src = image && typeof image.src === "string" ? image.src : "";
      if (src.includes("/effects/combo-v1/")) {
        const name = src.split("/").pop().replace(".png", "");
        window.__calfSprites.push(name);
        const tracked = name === "combo-label" || name === "multiply" || name.startsWith("digit-");
        if (name === "combo-label") {
          if (window.__calfPending) window.__calfCombos.push(window.__calfPending.join("+"));
          if (comboBox && comboSeq) window.__calfBoxes.push({ sequence: comboSeq.join("+"), ...comboBox });
          window.__calfPending = [name];
          comboBox = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity };
          comboSeq = [name];
        } else if (window.__calfPending && tracked) {
          window.__calfPending.push(name);
          comboSeq.push(name);
        }
        if (tracked && comboBox && rest.length >= 4) {
          const [dx, dy, dw, dh] = rest;
          const matrix = this.getTransform();
          const rect = this.canvas.getBoundingClientRect();
          const k = this.canvas.width / rect.width;
          for (const [x, y] of [[dx, dy], [dx + dw, dy], [dx, dy + dh], [dx + dw, dy + dh]]) {
            const px = rect.left + (matrix.a * x + matrix.c * y + matrix.e) / k;
            const py = rect.top + (matrix.b * x + matrix.d * y + matrix.f) / k;
            comboBox.minX = Math.min(comboBox.minX, px);
            comboBox.maxX = Math.max(comboBox.maxX, px);
            comboBox.minY = Math.min(comboBox.minY, py);
            comboBox.maxY = Math.max(comboBox.maxY, py);
          }
        }
      }
      return originalDraw.call(this, image, ...rest);
    };
    window.__calfRaf = new Set();
    const request = window.requestAnimationFrame.bind(window), cancel = window.cancelAnimationFrame.bind(window);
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
}

async function drop(page, box, index) {
  await page.locator('[data-testid="calf-board"]').click({
    position: { x: box.width * (0.08 + 0.84 * ((index * 73) % 101) / 100), y: Math.min(100, box.height / 2) },
    force: true,
  });
  await page.clock.runFor(650);
}

async function openGame(browser, viewport, { reducedMotion = "no-preference", blockAssets = false } = {}) {
  const context = await browser.newContext({ viewport, reducedMotion });
  const page = await context.newPage();
  page.__errors = [];
  page.on("pageerror", (error) => { if (!/music\.163\.com|Blocked a frame|play\(\) failed|autoplay/.test(error.message)) page.__errors.push(error.message); });
  if (blockAssets) await page.route("**/effects/combo-v1/*.png", (route) => route.abort());
  await instrument(page);
  await page.goto(`${baseURL}/games/merge-calf`);
  await page.getByRole("dialog", { name: "先玩个明白", exact: true }).getByRole("button", { name: "先看看", exact: true }).click();
  await page.getByRole("button", { name: "开始游戏", exact: true }).waitFor();
  await page.clock.install();
  await page.getByRole("button", { name: "开始游戏", exact: true }).click();
  const box = await page.locator('[data-testid="calf-board"]').boundingBox();
  return { context, page, box };
}

const browser = await chromium.launch();
const report = { combos: [], spriteIds: [], errors: [], reducedMotion: null, fxSwitch: null, fallback: null };
try {
  const mobile = await openGame(browser, { width: 430, height: 900 });
  const { page, box } = mobile;
  let drops = 0;
  for (; drops < 220; drops++) {
    await drop(page, box, drops);
    const state = await page.evaluate(() => ({ sprites: window.__calfSprites, score: Number(document.querySelector('[data-testid="calf-score"]')?.textContent ?? 0) }));
    if (state.score > 0 && state.sprites.includes("combo-label")) break;
  }
  expect(drops).toBeLessThan(220);
  const spriteState = await page.evaluate(() => ({ sprites: window.__calfSprites, combos: window.__calfCombos, boxes: window.__calfBoxes }));
  report.spriteIds = [...new Set(spriteState.sprites)].sort();
  report.combos = [...new Set(spriteState.combos)];
  expect(report.spriteIds).toContain("combo-label");
  expect(report.spriteIds).toContain("multiply");
  expect(report.spriteIds.some((id) => id.startsWith("digit-"))).toBe(true);
  expect(report.combos.length).toBeGreaterThan(0);
  expect(report.combos[0]).toContain("combo-label+multiply+digit-");
  const boxes = spriteState.boxes.map((box) => ({
    ...box,
    width: +(box.maxX - box.minX).toFixed(1),
    height: +(box.maxY - box.minY).toFixed(1),
    centerX: +((box.minX + box.maxX) / 2).toFixed(1),
    centerY: +((box.minY + box.maxY) / 2).toFixed(1),
  }));
  report.boxes = {
    count: boxes.length,
    widest: Math.max(...boxes.map((box) => box.width)),
    centerX: +(boxes.reduce((sum, box) => sum + box.centerX, 0) / boxes.length).toFixed(1),
    centerY: +(boxes.reduce((sum, box) => sum + box.centerY, 0) / boxes.length).toFixed(1),
    top: Math.min(...boxes.map((box) => box.minY)),
    bottom: Math.max(...boxes.map((box) => box.maxY)),
    sample: boxes.filter((box, index) => index % 40 === 0).slice(0, 4),
  };
  expect(report.boxes.widest).toBeLessThanOrEqual(430 * 0.7 + 1);
  expect(Math.abs(report.boxes.centerX - (box.x + box.width / 2))).toBeLessThan(12);
  expect(Math.abs(report.boxes.centerY - (box.y + box.height / 2))).toBeLessThan(12);
  expect(report.boxes.top).toBeGreaterThan(0);
  expect(report.boxes.bottom).toBeLessThan(900);
  await page.screenshot({ path: `${artifacts}/combo-mobile.png` });

  // Effects (including sprites) must freeze with the simulation while paused.
  await page.getByRole("button", { name: "暂停", exact: true }).click();
  await expect(page.getByRole("button", { name: "继续游戏", exact: true })).toBeVisible();
  const frozen = await page.locator('[data-testid="calf-board"]').evaluate((element) => element.toDataURL());
  await page.clock.runFor(4000);
  expect(await page.locator('[data-testid="calf-board"]').evaluate((element) => element.toDataURL())).toBe(frozen);
  expect(await page.evaluate(() => window.__calfRaf.size)).toBe(0);

  // The switch must turn sprites off without touching the simulation.
  await page.getByRole("button", { name: "规则", exact: true }).click();
  const fxSwitch = page.getByRole("switch", { name: "动态特效", exact: true });
  await expect(fxSwitch).toBeVisible();
  expect(await fxSwitch.getAttribute("aria-checked")).toBe("true");
  await fxSwitch.click();
  expect(await fxSwitch.getAttribute("aria-checked")).toBe("false");
  await page.getByRole("button", { name: "知道了", exact: true }).click();
  await page.getByRole("button", { name: "继续游戏", exact: true }).click();
  const scoreBefore = Number(await page.locator('[data-testid="calf-score"]').textContent());
  for (let i = 0; i < 6; i++) await drop(page, box, 50 + i);
  const scoreAfter = Number(await page.locator('[data-testid="calf-score"]').textContent());
  expect(scoreAfter).toBeGreaterThanOrEqual(scoreBefore);
  report.fxSwitch = { before: "true", after: "false", scoreBefore, scoreAfter };

  await page.getByRole("button", { name: "暂停", exact: true }).click();
  await page.getByRole("button", { name: "规则", exact: true }).click();
  await page.getByRole("switch", { name: "动态特效", exact: true }).click();
  expect(await page.getByRole("switch", { name: "动态特效", exact: true }).getAttribute("aria-checked")).toBe("true");
  await page.getByRole("button", { name: "知道了", exact: true }).click();
  await page.getByRole("link", { name: "返回网站", exact: true }).click();
  await page.locator(".site-header").waitFor();
  expect(await page.evaluate(() => window.__calfRaf.size)).toBe(0);
  expect(page.__errors).toEqual([]);
  report.errors.push(...page.__errors);
  await mobile.context.close();

  // Desktop screenshot at the same combo moment.
  const desktop = await openGame(browser, { width: 1280, height: 900 });
  for (let i = 0; i < 180; i++) {
    await drop(desktop.page, desktop.box, i);
    if (await desktop.page.evaluate(() => window.__calfSprites.includes("combo-label"))) break;
  }
  const desktopBoxes = await desktop.page.evaluate(() => window.__calfBoxes);
  expect(desktopBoxes.length).toBeGreaterThan(0);
  for (const badge of desktopBoxes) {
    expect(Math.abs((badge.minX + badge.maxX) / 2 - (desktop.box.x + desktop.box.width / 2))).toBeLessThan(2);
  }
  await desktop.page.screenshot({ path: `${artifacts}/combo-desktop.png` });
  expect(desktop.page.__errors).toEqual([]);
  await desktop.context.close();

  // Blocking every sprite must leave a playable, text-fallback game.
  const fallback = await openGame(browser, { width: 430, height: 900 }, { blockAssets: true });
  for (let i = 0; i < 140; i++) {
    await drop(fallback.page, fallback.box, i);
    const state = await fallback.page.evaluate(() => ({ score: Number(document.querySelector('[data-testid="calf-score"]')?.textContent ?? 0), texts: window.__calfTexts }));
    if (state.score > 0 && state.texts.length > 0) break;
  }
  const fallbackTexts = await fallback.page.evaluate(() => window.__calfTexts);
  expect(fallbackTexts.length).toBeGreaterThan(0);
  expect(fallback.page.__errors).toEqual([]);
  report.fallback = { rendered: fallbackTexts[0], errors: [] };
  await fallback.context.close();

  // System preference forces the switch off.
  const reduced = await openGame(browser, { width: 430, height: 900 }, { reducedMotion: "reduce" });
  await reduced.page.getByRole("button", { name: "规则", exact: true }).click();
  const reducedSwitch = reduced.page.getByRole("switch", { name: "动态特效", exact: true });
  expect(await reducedSwitch.isDisabled()).toBe(true);
  expect(await reducedSwitch.getAttribute("aria-checked")).toBe("false");
  report.reducedMotion = { disabled: true, checked: false };
  await reduced.context.close();

  console.log(JSON.stringify({ ...report, artifacts }, null, 2));
} finally {
  await browser.close();
}
