/**
 * 首页小车 / 时间轴滚动行为回归（V2：写入去重、隐藏暂停、离屏稳定态）。
 * 需要诊断生产构建在 PERF_URL（默认 http://127.0.0.1:3210）运行。
 * 参考位置来自 artifacts/brand-perf/traveler-after.json（V1 几何缓存版）。
 */
import { chromium, expect } from "@playwright/test";
import { mkdir, readFile, writeFile } from "node:fs/promises";

const base = process.env.PERF_URL || "http://127.0.0.1:3210";
const out = "artifacts/brand-perf/v2-behavior";
await mkdir(out, { recursive: true });
const reference = JSON.parse(await readFile("artifacts/brand-perf/traveler-after.json", "utf8"));

const FIXTURES = [
  ["**/api/v1/visitors", { enabled: true, count: 1234 }],
  ["**/api/account", { enabled: true, user: null }],
  ["**/api/v1/comments", { enabled: true, comments: [] }],
  ["**/api/community/status", { enabled: true }],
  ["**/api/announcements/current", { announcement: null }],
  ["**/api/account/check-in", { ok: true, checkin: { checkedInToday: false, totalDays: 7, lastCheckinDate: null } }],
];

const browser = await chromium.launch({ headless: true });
const results = { positions: [], reverse: null, visibility: null, resize: null, reducedMotion: null, endStateWrites: null, errors: [] };

async function openPage(context) {
  const page = await context.newPage();
  page.on("pageerror", (error) => results.errors.push(error.message));
  await page.addInitScript(() => sessionStorage.setItem("niuren-home-login-prompt-dismissed", "1"));
  for (const [path, json] of FIXTURES) await page.route(path, (route) => route.fulfill({ json }));
  await page.route("**/*.mp4", (route) => route.abort());
  await page.goto(`${base}/`, { waitUntil: "domcontentloaded", timeout: 120_000 });
  await page.waitForTimeout(3000);
  return page;
}

const readTraveler = (page) => page.evaluate(() => {
  const traveler = document.querySelector(".timeline-traveler");
  const rect = traveler.getBoundingClientRect();
  return {
    scrollY: Math.round(window.scrollY),
    x: +rect.x.toFixed(1),
    y: +rect.y.toFixed(1),
    opacity: getComputedStyle(traveler).opacity,
    left: traveler.style.left,
    top: traveler.style.top,
    hidden: document.querySelector(".time-machine-button")?.dataset.travelerOccluded === "true",
  };
});

// 1) 十个滚动位置与 V1 参考对齐
{
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await openPage(context);
  for (const entry of reference) {
    await page.evaluate((top) => window.scrollTo({ top, behavior: "instant" }), entry.scrollY);
    await page.waitForTimeout(650);
    const current = await readTraveler(page);
    const dx = +(Math.abs(current.x - entry.traveler.x)).toFixed(1);
    const dy = +(Math.abs(current.y - entry.traveler.y)).toFixed(1);
    results.positions.push({ scrollY: entry.scrollY, current, reference: entry.traveler, dx, dy, hidden: current.hidden, referenceHidden: entry.machineHidden });
    expect(dx).toBeLessThanOrEqual(1.5);
    expect(dy).toBeLessThanOrEqual(1.5);
    expect(current.hidden).toBe(entry.machineHidden);
    await page.screenshot({ path: `${out}/scroll-${entry.scrollY}.png`, animations: "disabled" });
  }
  // 2) 快速反向滚动：从底部直接回到顶部
  await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" }));
  await page.waitForTimeout(900);
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  await page.waitForTimeout(900);
  const top = await readTraveler(page);
  const expectedTop = reference[0].traveler;
  results.reverse = { top, expected: expectedTop, dx: +(Math.abs(top.x - expectedTop.x)).toFixed(1), dy: +(Math.abs(top.y - expectedTop.y)).toFixed(1) };
  expect(results.reverse.dx).toBeLessThanOrEqual(1.5);
  expect(results.reverse.dy).toBeLessThanOrEqual(1.5);
  await page.screenshot({ path: `${out}/reverse-top.png`, animations: "disabled" });

  // 3) 滚动中隐藏与恢复
  await page.evaluate(() => window.scrollTo({ top: 2400, behavior: "instant" }));
  await page.waitForTimeout(700);
  const beforeHide = await readTraveler(page);
  // headless 下多标签页不会真正把 page 置为 hidden，用真实 DOM 事件 + 只读属性覆写模拟同一路径。
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await page.waitForTimeout(200);
  const hiddenState = await page.evaluate(() => document.visibilityState);
  const hiddenWrites = await page.evaluate(async () => {
    let mutations = 0;
    const observer = new MutationObserver((records) => { mutations += records.length; });
    observer.observe(document.querySelector(".home-journey"), { subtree: true, attributes: true, attributeFilter: ["style", "d", "viewBox"] });
    window.scrollTo({ top: 5200, behavior: "instant" });
    for (let index = 0; index < 20; index += 1) {
      window.dispatchEvent(new Event("scroll"));
      await new Promise((resolve) => requestAnimationFrame(resolve));
    }
    observer.disconnect();
    return mutations;
  });
  const hiddenScrollY = await page.evaluate(() => Math.round(window.scrollY));
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await page.waitForTimeout(900);
  const afterShow = await readTraveler(page);
  const expected5200 = reference.find((entry) => entry.scrollY === 5200)?.traveler;
  results.visibility = {
    beforeHide, hiddenState, hiddenWrites, hiddenScrollY, afterShow, expected: expected5200,
    dx: expected5200 ? +(Math.abs(afterShow.x - expected5200.x)).toFixed(1) : null,
    dy: expected5200 ? +(Math.abs(afterShow.y - expected5200.y)).toFixed(1) : null,
  };
  expect(hiddenState).toBe("hidden");
  expect(hiddenWrites).toBe(0);
  expect(hiddenScrollY).toBe(5200);
  expect(results.visibility.dx).toBeLessThanOrEqual(1.5);
  expect(results.visibility.dy).toBeLessThanOrEqual(1.5);
  await page.screenshot({ path: `${out}/after-visible.png`, animations: "disabled" });

  // 4) Resize 后缓存与状态刷新（断点切换会重建几何）
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(900);
  const mobile = await readTraveler(page);
  await page.screenshot({ path: `${out}/resize-390.png`, animations: "disabled" });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.waitForTimeout(600);
  // 断点切换后文档高度与滚动位置都会变化：显式回到 1400 再与桌面基线比较，
  // 验证的是"缓存重建后能正确重算"，而不是跨布局沿用旧的 scrollY。
  await page.evaluate(() => window.scrollTo({ top: 1400, behavior: "instant" }));
  await page.waitForTimeout(800);
  const desktop = await readTraveler(page);
  const expectedAfterResize = reference.find((entry) => entry.scrollY === 1400)?.traveler;
  results.resize = {
    mobile, desktop, expected: expectedAfterResize,
    dx: expectedAfterResize ? +(Math.abs(desktop.x - expectedAfterResize.x)).toFixed(1) : null,
    dy: expectedAfterResize ? +(Math.abs(desktop.y - expectedAfterResize.y)).toFixed(1) : null,
  };
  expect(mobile.opacity).toBe("1");
  expect(results.resize.dx).toBeLessThanOrEqual(2);
  expect(results.resize.dy).toBeLessThanOrEqual(2);
  await page.screenshot({ path: `${out}/resize-1440.png`, animations: "disabled" });

  // 5) 稳定终点不重复写样式：滚到底后触发 30 次滚动事件
  await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" }));
  await page.waitForTimeout(700);
  const writes = await page.evaluate(async () => {
    let mutations = 0;
    const details = [];
    const observer = new MutationObserver((records) => {
      mutations += records.length;
      for (const record of records) {
        if (details.length < 8) details.push({ target: record.target.getAttribute("class") || record.target.tagName, attr: record.attributeName, value: record.attributeName === "style" ? record.target.getAttribute("style") : record.target.getAttribute(record.attributeName) });
      }
    });
    const traveler = document.querySelector(".timeline-traveler");
    observer.observe(document.querySelector(".home-journey"), { subtree: true, attributes: true, attributeFilter: ["style", "d", "viewBox"] });
    for (let index = 0; index < 30; index += 1) {
      window.dispatchEvent(new Event("scroll"));
      await new Promise((resolve) => requestAnimationFrame(resolve));
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
    observer.disconnect();
    return { mutations, details, travelerStyle: traveler.getAttribute("style") };
  });
  results.endStateWrites = writes;
  if (writes.mutations > 2) console.log("END_STATE_DETAILS", JSON.stringify(writes.details, null, 1));
  expect(writes.mutations).toBeLessThanOrEqual(2);
  await context.close();
}

// 6) prefers-reduced-motion：无入场动画，小车仍可见且位置可用
{
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  const page = await openPage(context);
  await page.evaluate(() => window.scrollTo({ top: 1400, behavior: "instant" }));
  await page.waitForTimeout(700);
  const reduced = await readTraveler(page);
  const expected = reference.find((entry) => entry.scrollY === 1400)?.traveler;
  results.reducedMotion = { reduced, expected, dx: +(Math.abs(reduced.x - expected.x)).toFixed(1), dy: +(Math.abs(reduced.y - expected.y)).toFixed(1) };
  expect(reduced.opacity).toBe("1");
  expect(results.reducedMotion.dx).toBeLessThanOrEqual(1.5);
  expect(results.reducedMotion.dy).toBeLessThanOrEqual(1.5);
  await page.screenshot({ path: `${out}/reduced-motion-1400.png`, animations: "disabled" });
  await context.close();
}

// 7) 320 / 390 / 768 断点下不报错、位置有效
{
  for (const width of [320, 390, 768]) {
    const context = await browser.newContext({ viewport: { width, height: 900 }, isMobile: width < 600, hasTouch: width < 600 });
    const page = await openPage(context);
    await page.evaluate(() => window.scrollTo({ top: 1800, behavior: "instant" }));
    await page.waitForTimeout(700);
    const state = await readTraveler(page);
    results[`width-${width}`] = state;
    expect(Number.isFinite(state.x)).toBe(true);
    expect(state.opacity).toBe("1");
    await page.screenshot({ path: `${out}/width-${width}.png`, animations: "disabled" });
    await context.close();
  }
}

await writeFile(`${out}/results.json`, JSON.stringify(results, null, 2));
await browser.close();
console.log(JSON.stringify({
  positions: results.positions.map((entry) => `${entry.scrollY}:dx=${entry.dx},dy=${entry.dy}`),
  reverse: results.reverse,
  visibility: results.visibility,
  resize: results.resize,
  endStateWrites: results.endStateWrites,
  reducedMotion: results.reducedMotion,
  errors: results.errors,
}, null, 2));
