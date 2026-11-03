/**
 * 首页时间轴视觉验收。PHASE=before 记录基线，PHASE=after 对比并断言布局未漂移。
 * 用法：ALLOW_MISSING_AUDIO_FILES=true npm run dev 之后执行
 *   PHASE=before node scripts/check-home-timeline-ui.mjs
 *   PHASE=after  node scripts/check-home-timeline-ui.mjs
 */
import { chromium, expect } from "@playwright/test";
import { mkdir, readFile, writeFile } from "node:fs/promises";

const base = process.env.HOME_REVIEW_URL || "http://127.0.0.1:3000";
const phase = process.env.PHASE === "after" ? "after" : "before";
const out = `artifacts/brand-timeline/${phase}`;
await mkdir(out, { recursive: true });

const fixtures = [
  ["**/api/v1/visitors", { enabled: true, count: 1234 }],
  ["**/api/account", { enabled: true, user: { id: "a".repeat(64), name: "小牛", email: "ui@example.com", publicNumber: 2600100, avatarUrl: null } }],
  ["**/api/v1/comments", { enabled: true, comments: [] }],
  ["**/api/community/status", { enabled: true }],
  ["**/api/announcements/current", { announcement: null }],
  ["**/api/account/check-in", { ok: true, checkin: { checkedInToday: false, totalDays: 7, lastCheckinDate: null } }],
];

const browser = await chromium.launch({ headless: true });
const results = { phase, widths: {}, errors: [], hydration: [], consoleErrors: [] };

async function openTimeline(page) {
  await page.addInitScript(() => sessionStorage.setItem("niuren-home-login-prompt-dismissed", "1"));
  for (const [path, json] of fixtures) await page.route(path, (route) => route.fulfill({ json }));
  await page.goto(`${base}/`, { waitUntil: "domcontentloaded", timeout: 180_000 });
  await page.locator(".home-checkin-pill").first().waitFor({ timeout: 180_000 });
  await page.waitForTimeout(1200);
  // 逐屏滚动触发 IntersectionObserver 的卡片揭示，再回到顶部。
  await page.evaluate(async () => {
    const stage = document.querySelector(".timeline-stage");
    const target = stage ? stage.getBoundingClientRect().height : 0;
    const step = Math.max(320, window.innerHeight * 0.7);
    for (let offset = 0; offset <= target + window.innerHeight; offset += step) {
      window.scrollTo({ top: offset, behavior: "instant" });
      await new Promise((resolve) => setTimeout(resolve, 40));
    }
    window.scrollTo({ top: 0, behavior: "instant" });
  });
  await page.waitForTimeout(900);
}

const collect = (page) => page.evaluate(() => {
  const rect = (node) => {
    const r = node.getBoundingClientRect();
    return { x: +r.x.toFixed(2), y: +r.y.toFixed(2), w: +r.width.toFixed(2), h: +r.height.toFixed(2) };
  };
  const styleOf = (node) => {
    const s = getComputedStyle(node);
    return {
      background: s.backgroundImage.slice(0, 160), backgroundCol: s.backgroundColor,
      border: s.border, radius: s.borderRadius, shadow: s.boxShadow.slice(0, 260), padding: s.padding,
      color: s.color, font: s.fontFamily, fontSize: s.fontSize, opacity: s.opacity, transform: s.transform,
      overflow: s.overflow, position: s.position,
    };
  };
  const stage = document.querySelector(".timeline-stage");
  const nodes = Array.from(document.querySelectorAll(".timeline-node"));
  const polaroids = Array.from(document.querySelectorAll(".timeline-node .polaroid"));
  const pins = Array.from(document.querySelectorAll(".timeline-node .pin"));
  const years = Array.from(document.querySelectorAll(".timeline-year"));
  const path = document.querySelector(".timeline-line-progress");
  const continues = document.querySelector(".timeline-continues");
  const section = document.querySelector(".timeline-section");
  return {
    section: section ? rect(section) : null,
    stage: stage ? rect(stage) : null,
    stageStyle: stage ? styleOf(stage) : null,
    stageScrollHeight: stage ? stage.scrollHeight : null,
    nodes: nodes.map((node) => ({ rect: rect(node), style: styleOf(node), visible: node.classList.contains("is-visible") })),
    polaroids: polaroids.map((node) => ({ rect: rect(node), style: styleOf(node), tilt: getComputedStyle(node).getPropertyValue("--card-tilt").trim() })),
    pins: pins.map((node) => ({ rect: rect(node), style: styleOf(node) })),
    years: years.map((node) => ({ rect: rect(node), style: styleOf(node), text: node.textContent })),
    path: path ? {
      d: path.getAttribute("d"), stroke: getComputedStyle(path).stroke, width: getComputedStyle(path).strokeWidth,
      bbox: (() => { const b = path.getBBox(); return { x: +b.x.toFixed(2), y: +b.y.toFixed(2), w: +b.width.toFixed(2), h: +b.height.toFixed(2) }; })(),
    } : null,
    continues: continues ? { rect: rect(continues), style: styleOf(continues) } : null,
    overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    revealedCount: nodes.filter((node) => node.classList.contains("is-visible")).length,
  };
});

for (const width of [1440, 1024, 768, 390, 320]) {
  const context = await browser.newContext({ viewport: { width, height: 950 }, isMobile: width < 600, hasTouch: width < 600 });
  const page = await context.newPage();
  page.on("pageerror", (error) => results.errors.push(`[${width}] ${error.message}`));
  page.on("console", (message) => {
    if (message.type() !== "error") return;
    const text = message.text();
    if (/hydration|hydrated but|didn't match/i.test(text)) results.hydration.push(`[${width}] ${text}`);
    else if (!/404|Failed to load resource|net::ERR/i.test(text)) results.consoleErrors.push(`[${width}] ${text}`);
  });
  await openTimeline(page);
  const data = await collect(page);
  results.widths[width] = data;

  // 顶部区域
  await page.locator(".timeline-stage").scrollIntoViewIfNeeded();
  await page.evaluate(() => {
    const stage = document.querySelector(".timeline-stage");
    if (!stage) return;
    window.scrollTo({ top: stage.getBoundingClientRect().top + window.scrollY - 70, behavior: "instant" });
  });
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${out}/${width}-timeline-top.png`, animations: "disabled" });
  // 中部节点
  await page.evaluate(() => {
    const node = document.querySelectorAll(".timeline-node")[5];
    if (!node) return;
    const r = node.getBoundingClientRect();
    window.scrollTo({ top: r.top + window.scrollY - window.innerHeight * 0.3, behavior: "instant" });
  });
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${out}/${width}-timeline-mid.png`, animations: "disabled" });
  // 单卡片特写
  const target = page.locator(".timeline-node .polaroid").nth(2);
  await target.scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  await target.screenshot({ path: `${out}/${width}-polaroid.png`, animations: "disabled" });
  // 交互态：hover 抬升与键盘焦点
  if (width >= 768) {
    const before = await target.boundingBox();
    await target.hover();
    await page.waitForTimeout(350);
    const after = await target.boundingBox();
    data.hoverLift = +(before.y - after.y).toFixed(2);
    await target.screenshot({ path: `${out}/${width}-polaroid-hover.png`, animations: "disabled" });
    await page.mouse.move(0, 0);
  }
  await target.focus();
  data.focusOutline = await target.evaluate((node) => {
    const s = getComputedStyle(node);
    return { style: s.outlineStyle, width: parseFloat(s.outlineWidth), color: s.outlineColor, offset: s.outlineOffset };
  });
  await target.screenshot({ path: `${out}/${width}-polaroid-focus.png`, animations: "disabled" });
  await context.close();
}

// 打开事件弹窗：材质改动不得影响按钮点击与弹窗关闭。
{
  const context = await browser.newContext({ viewport: { width: 1440, height: 950 } });
  const page = await context.newPage();
  await openTimeline(page);
  const card = page.locator(".timeline-node .polaroid").first();
  await card.scrollIntoViewIfNeeded();
  await card.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible({ timeout: 15_000 });
  results.modal = { opened: await dialog.isVisible() };
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0, { timeout: 15_000 });
  results.modal.closedByEscape = true;
  await context.close();
}

// 减少动画：不得出现位移与揭示动画，卡片必须仍然可见可点。
{
  const context = await browser.newContext({ viewport: { width: 1440, height: 950 }, reducedMotion: "reduce" });
  const page = await context.newPage();
  await openTimeline(page);
  const reduced = await page.evaluate(() => {
    const nodes = Array.from(document.querySelectorAll(".timeline-node"));
    const card = nodes[0]?.querySelector(".polaroid");
    return {
      nodeOpacity: nodes[0] ? getComputedStyle(nodes[0]).opacity : null,
      cardTransform: card ? getComputedStyle(card).transform : null,
      cardTransition: card ? getComputedStyle(card).transitionDuration : null,
      revealedCount: nodes.filter((node) => node.classList.contains("is-visible")).length,
    };
  });
  results.reducedMotion = reduced;
  await page.locator(".timeline-stage").scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${out}/reduced-timeline.png`, animations: "disabled" });
  await context.close();
}

await writeFile(`${out}/measure.json`, JSON.stringify(results, null, 2));

if (phase === "after") {
  let baseline;
  try {
    baseline = JSON.parse(await readFile("artifacts/brand-timeline/before/measure.json", "utf8"));
  } catch {
    throw new Error("缺少迁移前基线：请先运行 PHASE=before node scripts/check-home-timeline-ui.mjs");
  }
  for (const width of [1440, 1024, 768, 390, 320]) {
    const now = results.widths[width];
    const before = baseline.widths[width];
    expect(now.stage.w).toBeCloseTo(before.stage.w, 1);
    expect(now.stage.h).toBeCloseTo(before.stage.h, 1);
    expect(now.nodes.length).toBe(before.nodes.length);
    for (let index = 0; index < before.nodes.length; index += 1) {
      expect(now.nodes[index].rect.x).toBeCloseTo(before.nodes[index].rect.x, 1);
      expect(now.nodes[index].rect.y).toBeCloseTo(before.nodes[index].rect.y, 1);
      expect(now.nodes[index].rect.w).toBeCloseTo(before.nodes[index].rect.w, 1);
      expect(now.nodes[index].rect.h).toBeCloseTo(before.nodes[index].rect.h, 1);
      expect(now.polaroids[index].rect.w).toBeCloseTo(before.polaroids[index].rect.w, 1);
      expect(now.polaroids[index].rect.h).toBeCloseTo(before.polaroids[index].rect.h, 1);
      expect(now.polaroids[index].tilt).toBe(before.polaroids[index].tilt);
    }
    for (let index = 0; index < before.years.length; index += 1) {
      expect(now.years[index].rect.x).toBeCloseTo(before.years[index].rect.x, 1);
      expect(now.years[index].rect.y).toBeCloseTo(before.years[index].rect.y, 1);
    }
    for (let index = 0; index < before.pins.length; index += 1) {
      expect(now.pins[index].rect.x).toBeCloseTo(before.pins[index].rect.x, 1);
      expect(now.pins[index].rect.y).toBeCloseTo(before.pins[index].rect.y, 1);
      expect(now.pins[index].rect.w).toBeCloseTo(before.pins[index].rect.w, 1);
      expect(now.pins[index].rect.h).toBeCloseTo(before.pins[index].rect.h, 1);
    }
    expect(now.continues.rect.x).toBeCloseTo(before.continues.rect.x, 1);
    expect(now.continues.rect.y).toBeCloseTo(before.continues.rect.y, 1);
    expect(now.path.d).toBe(before.path.d);
    expect(now.overflow).toBe(false);
    expect(now.revealedCount).toBeGreaterThan(0);
    expect(now.focusOutline.width).toBeGreaterThanOrEqual(3);
    expect(now.focusOutline.style).toBe("solid");
    if (width >= 768) expect(now.hoverLift).toBeGreaterThan(2);
  }
  expect(results.reducedMotion.nodeOpacity).toBe("1");
  expect(results.reducedMotion.revealedCount).toBe(0);
}

await browser.close();
console.log(JSON.stringify({
  phase,
  widths: Object.fromEntries(Object.entries(results.widths).map(([width, value]) => [width, {
    stage: value.stage,
    nodes: value.nodes.length,
    first: value.nodes[0].rect,
    polaroid: value.polaroids[0].rect,
    tilt: value.polaroids[0].tilt,
    years: value.years.length,
    hoverLift: value.hoverLift ?? null,
    focus: value.focusOutline,
    revealed: value.revealedCount,
    overflow: value.overflow,
  }])),
  reducedMotion: results.reducedMotion,
  errors: results.errors,
  hydration: results.hydration,
  consoleErrors: results.consoleErrors,
}, null, 2));
