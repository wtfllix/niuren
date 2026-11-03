/**
 * Brand V1 正式首页迁移验收脚本。
 *
 * 用法：
 *   PHASE=before node scripts/check-brand-home-migration.mjs   # 迁移前基线（仅截图/度量）
 *   PHASE=after  node scripts/check-brand-home-migration.mjs   # 迁移后完整验收（含断言）
 *
 * 需要先运行 `npm run dev`（默认 http://127.0.0.1:3000，可用 HOME_REVIEW_URL 覆盖）。
 * 所有业务接口都在浏览器侧拦截，使用隔离 fixture：不登记真实访问、不签到、不写积分。
 * 截图与 JSON 写入被 Git 忽略的 artifacts/brand-home-{before,after}/。
 */
import { chromium, expect } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";

const base = process.env.HOME_REVIEW_URL || "http://127.0.0.1:3000";
const phase = process.env.PHASE === "after" ? "after" : "before";
const output = `artifacts/${phase === "before" ? "brand-home-before" : "brand-home-after"}`;
await mkdir(output, { recursive: true });

const comments = [
  { id: "c1", content: "这也太可爱了吧，牛崽冲！", createdAt: "2026-11-01T10:00:00.000Z", personId: "p1", personName: "苏弟", personSlug: "sudi" },
  { id: "c2", content: "每次看都笑出声，太治愈了", createdAt: "2026-11-01T10:01:00.000Z", personId: "p2", personName: "十一", personSlug: "shiyi" },
];

const browser = await chromium.launch({ headless: true });
const results = { phase, widths: {}, otherPages: {}, emptyState: null, reducedMotion: null, errors: [], hydration: [], consoleErrors: [] };

function track(page, width) {
  page.on("pageerror", (error) => results.errors.push(`[${width}] ${error.message}`));
  page.on("console", (message) => {
    if (message.type() !== "error") return;
    const text = message.text();
    if (/hydration|hydrated but|didn't match/i.test(text)) results.hydration.push(`[${width}] ${text}`);
    else if (!/404|Failed to load resource|net::ERR/i.test(text)) results.consoleErrors.push(`[${width}] ${text}`);
  });
}

/** 统一 fixture；返回可变的请求计数与受控的签到 POST 闸门。 */
async function prepare(page, options = {}) {
  const state = { postCount: 0, getCount: 0, visitorPosts: 0, checked: false, release: () => {}, failNextPost: options.failFirstPost === true };
  await page.addInitScript(() => {
    sessionStorage.setItem("niuren-home-login-prompt-dismissed", "1");
    window.__cls = [];
    try {
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) window.__cls.push({ value: entry.value, hadRecentInput: entry.hadRecentInput });
      }).observe({ type: "layout-shift", buffered: true });
    } catch {}
  });
  await page.route("**/api/v1/visitors", (route) => {
    state.visitorPosts += 1;
    return route.fulfill({ json: options.visitorsDisabled ? { enabled: false } : { enabled: true, count: 1234 } });
  });
  await page.route("**/api/account/check-in", async (route) => {
    if (route.request().method() === "GET") {
      state.getCount += 1;
      if (options.guest) return route.fulfill({ status: 401, json: { error: "请先登录。" } });
      await route.fulfill({ json: { ok: true, checkin: { checkedInToday: state.checked, totalDays: state.checked ? 8 : 7, lastCheckinDate: "2026-11-02" } } });
      return;
    }
    state.postCount += 1;
    if (options.gatePost && !state.checked) await new Promise((resolve) => { state.release = resolve; });
    if (state.failNextPost) {
      state.failNextPost = false;
      await route.fulfill({ status: 503, json: { error: "database unavailable" } });
      return;
    }
    state.checked = true;
    await route.fulfill({ json: { ok: true, newlyCheckedIn: true, checkin: { checkedInToday: true, totalDays: 8, lastCheckinDate: "2026-11-02" }, newHonors: [] } });
  });
  await page.route("**/api/account", (route) => route.fulfill({
    json: options.guest
      ? { enabled: true, user: null }
      : { enabled: true, user: { id: "a".repeat(64), name: "小牛测试账号", email: "ui@example.com", publicNumber: 2600100, avatarUrl: null } },
  }));
  await page.route("**/api/v1/comments", (route) => route.fulfill({ json: { enabled: !options.commentsDisabled, comments: options.commentsDisabled ? [] : comments } }));
  await page.route("**/api/community/status", (route) => route.fulfill({ json: { enabled: true } }));
  await page.route("**/api/announcements/current", (route) => route.fulfill({ json: { announcement: null } }));
  return state;
}

const readMetrics = (page) => page.evaluate(() => {
  const rect = (selector) => {
    const element = document.querySelector(selector);
    if (!element) return null;
    const box = element.getBoundingClientRect();
    const style = getComputedStyle(element);
    return {
      width: +box.width.toFixed(2), height: +box.height.toFixed(2), x: +box.x.toFixed(2), y: +box.y.toFixed(2),
      fontFamily: style.fontFamily, fontSize: style.fontSize, fontWeight: style.fontWeight,
      background: style.backgroundColor, backgroundImage: style.backgroundImage.slice(0, 120), border: style.border,
      borderRadius: style.borderRadius, boxShadow: style.boxShadow.slice(0, 220), color: style.color,
      outline: `${style.outlineStyle} ${style.outlineWidth} ${style.outlineColor}`,
    };
  };
  const navItems = Array.from(document.querySelectorAll(".main-nav > .nav-bubble, .main-nav .nav-menu-trigger")).map((node) => {
    const box = node.getBoundingClientRect();
    return {
      label: node.textContent.trim().replace(/\s+/g, " "), width: +box.width.toFixed(2), height: +box.height.toFixed(2),
      x: +box.x.toFixed(2), right: +box.right.toFixed(2), whiteSpace: getComputedStyle(node).whiteSpace,
    };
  });
  const cls = (window.__cls || []).reduce((sum, entry) => sum + (entry.hadRecentInput ? 0 : entry.value), 0);
  const resourceFonts = performance.getEntriesByType("resource")
    .filter((entry) => /\.woff2($|\?)/.test(entry.name))
    .map((entry) => ({ url: entry.name.replace(location.origin, ""), transferSize: entry.transferSize, decodedBodySize: entry.decodedBodySize }));
  return {
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
    overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    header: rect(".site-header"),
    headerInner: rect(".header-inner"),
    brand: rect(".brand"),
    visitor: rect(".visitor-banner"),
    checkin: rect(".home-checkin-pill"),
    account: rect(".nav-account-entry"),
    nav: rect(".main-nav"),
    navItems,
    replay: rect(".moment-replay"),
    replayHeader: rect(".moment-replay-header"),
    replayFooter: rect(".moment-replay-footer"),
    replayStage: rect(".moment-replay-stage"),
    watch: rect(".moment-watch-button"),
    heroTitle: rect(".moment-hero-intro h1"),
    hasScope: Boolean(document.querySelector("[data-niu-home]")),
    cls,
    clsEntries: window.__cls || [],
    islandFaces: Array.from(document.fonts).map((face) => ({ family: face.family, weight: face.weight, status: face.status })).filter((face) => /Niu Island/.test(face.family)),
    resourceFonts,
  };
});

async function platformFonts(context, page, selector) {
  const client = await context.newCDPSession(page);
  await client.send("DOM.enable");
  await client.send("CSS.enable");
  const { root } = await client.send("DOM.getDocument");
  const { nodeId } = await client.send("DOM.querySelector", { nodeId: root.nodeId, selector });
  const { fonts } = await client.send("CSS.getPlatformFontsForNode", { nodeId });
  await client.detach();
  return fonts;
}

for (const width of [1440, 1024, 768, 390, 320]) {
  const context = await browser.newContext({ viewport: { width, height: 950 }, isMobile: width < 600, hasTouch: width < 600, deviceScaleFactor: 1 });
  const page = await context.newPage();
  track(page, width);
  const state = await prepare(page, { gatePost: true });
  await page.goto(`${base}/`, { waitUntil: "domcontentloaded", timeout: 180_000 });
  await page.locator(".home-checkin-pill").first().waitFor({ state: "visible", timeout: 180_000 });
  await page.waitForTimeout(2500);

  const fontResponses = [];
  page.on("response", (response) => {
    if (response.request().resourceType() !== "font") return;
    const url = new URL(response.url());
    if (!url.pathname.includes("island-home")) return;
    fontResponses.push({ path: url.pathname, status: response.status(), contentLength: Number(response.headers()["content-length"] || 0) });
  });
  const loadApi = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.pathname.startsWith("/api/")) loadApi.push(url.pathname);
  });
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.locator(".home-checkin-pill").first().waitFor({ state: "visible", timeout: 180_000 });
  await page.waitForTimeout(2500);

  const metrics = await readMetrics(page);
  // 首屏加载后的累计布局位移（尚未进行任何交互，也没有字体回退探针）。
  const clsLoad = metrics.cls;
  const headerBox = await page.locator(".site-header").boundingBox();
  await page.screenshot({ path: `${output}/${width}-header.png`, clip: { x: 0, y: 0, width, height: Math.ceil(headerBox.y + headerBox.height + 8) }, animations: "disabled" });
  await page.locator(".moment-replay").scrollIntoViewIfNeeded();
  await page.waitForTimeout(400);
  const replayBox = await page.locator(".moment-replay").boundingBox();
  await page.screenshot({ path: `${output}/${width}-replay-promotion.png`, clip: { x: Math.max(0, replayBox.x - 14), y: Math.max(0, replayBox.y - 14), width: Math.min(width - Math.max(0, replayBox.x - 14), replayBox.width + 28), height: replayBox.height + 28 }, animations: "disabled" });
  await page.screenshot({ path: `${output}/${width}-viewport.png`, animations: "disabled" });

  const record = { ...metrics, clsLoad, loadApi: [...new Set(loadApi)].sort(), fontResponses, fontBytes: fontResponses.reduce((sum, entry) => sum + entry.contentLength, 0) };

  if (phase === "after") {
    // 1) 焦点：键盘聚焦必须出现单层 3px 森林绿外圈，当前页不得有常驻金色圈。
    const currentNav = await page.locator(".main-nav > .nav-bubble.is-current").evaluate((node) => getComputedStyle(node).outlineStyle);
    expect(currentNav).toBe("none");
    await page.locator(".main-nav > .nav-menu > .nav-menu-trigger").first().focus();
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Tab");
    const focusRing = await page.locator(".main-nav > .nav-menu > .nav-menu-trigger").first().evaluate((node) => {
      const style = getComputedStyle(node);
      return { style: style.outlineStyle, width: parseFloat(style.outlineWidth), color: style.outlineColor, focusVisible: node.matches(":focus-visible") };
    });
    expect(focusRing.focusVisible).toBe(true);
    expect(focusRing.style).toBe("solid");
    expect(focusRing.width).toBeGreaterThanOrEqual(3);
    expect(focusRing.color).toBe("rgb(49, 94, 75)");
    record.focusRing = focusRing;

    // 2) Hover / Pressed（仅精细指针）。
    if (width >= 768) {
      const trigger = page.locator(".main-nav > .nav-menu > .nav-menu-trigger").first();
      await trigger.hover();
      await expect.poll(() => trigger.evaluate((node) => new DOMMatrix(getComputedStyle(node).transform).m42)).toBeCloseTo(-1, 2);
      record.hoverLift = -1;
      await page.mouse.down();
      await expect.poll(() => trigger.evaluate((node) => new DOMMatrix(getComputedStyle(node).transform).m42)).toBeCloseTo(1, 2);
      record.pressedDrop = 1;
      await page.mouse.up();
      await page.mouse.move(0, 0);
    }

    // 3) 导航菜单：真实按钮打开、面板可见、Escape 关闭（不改变原有交互逻辑）。
    const menuTrigger = page.locator(".main-nav > .nav-menu > .nav-menu-trigger").first();
    await menuTrigger.click();
    await expect(page.locator(".nav-menu.is-open")).toHaveCount(1);
    await expect(page.locator(".nav-menu.is-open .nav-menu-panel")).toBeVisible();
    await page.screenshot({ path: `${output}/${width}-menu.png`, animations: "disabled" });
    await page.keyboard.press("Escape");
    await expect(page.locator(".nav-menu.is-open")).toHaveCount(0);
    record.menu = { opened: true, closedOnEscape: true };

    // 4) 签到：提交锁、加载态、已签到态与真实请求次数。
    const pill = page.getByRole("button", { name: "今日打卡" });
    await pill.scrollIntoViewIfNeeded();
    await pill.click();
    await page.waitForTimeout(150);
    const statePill = page.locator(".home-checkin-pill").first();
    const submittingText = (await statePill.textContent()).trim();
    await statePill.click({ force: true }).catch(() => {});
    state.release();
    await expect(page.locator(".home-checkin-pill.is-complete")).toBeVisible({ timeout: 20_000 });
    const completeText = (await statePill.textContent()).trim();
    expect(state.postCount).toBe(1);
    expect(submittingText).toBe("正在打卡…");
    expect(completeText).toContain("累计 8 天");
    record.checkin = { submittingText, completeText, postCount: state.postCount, getCount: state.getCount };
    const checkinBox = await statePill.boundingBox();
    record.checkinBox = { width: +checkinBox.width.toFixed(2), height: +checkinBox.height.toFixed(2) };
    const headerAfterCheckin = await page.locator(".site-header").boundingBox();
    await page.screenshot({ path: `${output}/${width}-checkin-complete.png`, clip: { x: 0, y: 0, width, height: Math.ceil(headerAfterCheckin.y + headerAfterCheckin.height + 8) }, animations: "disabled" });

    // 5) 轮播：切到影像项，验证视频属性、弹幕容器与焦点圈均未改变/可聚焦。
    const replay = page.locator(".moment-replay");
    await replay.scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    await page.locator(".moment-replay-controls > button").nth(1).click();
    await page.waitForTimeout(800);
    record.video = await page.locator(".moment-replay video").evaluate((node) => ({
      src: node.getAttribute("src"), poster: node.getAttribute("poster"), muted: node.muted, playsInline: node.playsInline, preload: node.preload,
    }));
    record.danmakuItems = await page.locator(".moment-replay-danmaku .moment-danmaku-item").count();
    record.danmakuContainer = await page.locator(".moment-replay-danmaku").evaluate((node) => {
      const style = getComputedStyle(node);
      return { position: style.position, overflow: style.overflow, zIndex: style.zIndex, inset: style.inset };
    });
    const replayBox2 = await replay.boundingBox();
    await page.screenshot({ path: `${output}/${width}-replay-moment.png`, clip: { x: Math.max(0, replayBox2.x - 14), y: Math.max(0, replayBox2.y - 14), width: Math.min(width - Math.max(0, replayBox2.x - 14), replayBox2.width + 28), height: replayBox2.height + 28 }, animations: "disabled" });
    await page.locator(".moment-replay-controls > button").first().focus();
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Tab");
    record.carouselFocusRing = await page.locator(".moment-replay-controls > button").first().evaluate((node) => {
      const style = getComputedStyle(node);
      return { style: style.outlineStyle, width: parseFloat(style.outlineWidth), color: style.outlineColor };
    });
    expect(record.carouselFocusRing.color).toBe("rgb(49, 94, 75)");

    // 6) 字体实际字形来源：导航中文必须来自自定义 Noto，人数数字来自自定义 Nunito。
    record.platformFonts = {
      nav: await platformFonts(context, page, ".main-nav > .nav-menu > .nav-menu-trigger"),
      counter: await platformFonts(context, page, ".visitor-banner strong"),
      title: await platformFonts(context, page, ".moment-replay-current h2"),
    };
    // 未收录字符（生僻字）必须回退系统字体，不能出现豆腐块。
    const fallback = await page.evaluate(() => {
      const host = document.querySelector(".visitor-banner");
      if (!host) return null;
      const probe = document.createElement("span");
      probe.id = "font-fallback-probe";
      probe.textContent = "𠮷";
      host.append(probe);
      const box = probe.getBoundingClientRect();
      return { width: +box.width.toFixed(2), family: getComputedStyle(probe).fontFamily };
    });
    record.fallbackProbe = fallback;
    record.platformFonts.fallback = await platformFonts(context, page, "#font-fallback-probe");
    await page.evaluate(() => document.getElementById("font-fallback-probe")?.remove());
    expect(fallback.width).toBeGreaterThan(0);
    // CDP 返回的是上游字体文件内部家族名（如 Noto Sans SC Thin / Nunito ExtraLight Black），
    // 因此用 isCustomFont + PostScript 名判定，而不是匹配 CSS 别名。
    const usesCustom = (fonts, postScript) => fonts.some((font) => font.isCustomFont && /postScriptName/.test("postScriptName") && String(font.postScriptName).includes(postScript) && font.glyphCount > 0);
    record.platformFontSummary = {
      nav: record.platformFonts.nav.map((font) => `${font.postScriptName}${font.isCustomFont ? "" : " (system)"}`),
      counter: record.platformFonts.counter.map((font) => `${font.postScriptName}${font.isCustomFont ? "" : " (system)"}`),
      fallback: record.platformFonts.fallback.map((font) => `${font.postScriptName}${font.isCustomFont ? "" : " (system)"}`),
    };
    expect(usesCustom(record.platformFonts.nav, "NotoSansSC")).toBe(true);
    expect(usesCustom(record.platformFonts.counter, "Nunito")).toBe(true);
    expect(record.platformFonts.fallback.every((font) => !font.isCustomFont)).toBe(true);

    // 7) 对照截图：同一份 DOM 移除首页作用域即为迁移前视觉（本迁移只改作用域内的 CSS）。
    if (width === 1440 || width === 390) {
      await page.evaluate(() => document.querySelectorAll("[data-niu-home], [data-niu-brand]").forEach((node) => {
        node.removeAttribute("data-niu-home");
        node.removeAttribute("data-niu-brand");
      }));
      await page.waitForTimeout(400);
      const legacyHeader = await page.locator(".site-header").boundingBox();
      await page.screenshot({ path: `${output}/${width}-header-legacy.png`, clip: { x: 0, y: 0, width, height: Math.ceil(legacyHeader.y + legacyHeader.height + 8) }, animations: "disabled" });
      const legacyReplay = await replay.boundingBox();
      await page.screenshot({ path: `${output}/${width}-replay-moment-legacy.png`, clip: { x: Math.max(0, legacyReplay.x - 14), y: Math.max(0, legacyReplay.y - 14), width: Math.min(width - Math.max(0, legacyReplay.x - 14), legacyReplay.width + 28), height: legacyReplay.height + 28 }, animations: "disabled" });
    }
  }

  record.cls = +(await page.evaluate(() => (window.__cls || []).reduce((sum, entry) => sum + (entry.hadRecentInput ? 0 : entry.value), 0))).toFixed(4);
  record.overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  const apiRequests = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.pathname.startsWith("/api/")) apiRequests.push(`${request.method()} ${url.pathname}`);
  });
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForTimeout(2500);
  record.api = [...new Set(apiRequests)].sort();
  results.widths[width] = record;
  await context.close();
}

for (const [name, path] of [["account", "/account"], ["map", "/map"], ["ranking", "/ranking"]]) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  track(page, name);
  await prepare(page);
  await page.goto(`${base}${path}`, { waitUntil: "domcontentloaded", timeout: 180_000 });
  await page.waitForTimeout(2500);
  const data = await page.evaluate(() => {
    const header = document.querySelector(".site-header");
    const nav = document.querySelector(".main-nav .nav-bubble");
    const box = header?.getBoundingClientRect();
    const navBox = nav?.getBoundingClientRect();
    const style = nav ? getComputedStyle(nav) : null;
    return {
      headerHeight: box ? +box.height.toFixed(2) : null,
      navBubble: navBox ? { width: +navBox.width.toFixed(2), height: +navBox.height.toFixed(2) } : null,
      navFont: style?.fontFamily, navBackground: style?.backgroundColor, navShadow: style?.boxShadow.slice(0, 120), navRadius: style?.borderRadius,
      bodyFont: getComputedStyle(document.body).fontFamily,
      hasHomeScope: Boolean(document.querySelector("[data-niu-home]")),
      hasBrandScope: Boolean(document.querySelector("[data-niu-brand]")),
      islandFaces: Array.from(document.fonts).map((face) => face.family).filter((family) => /Niu Island/.test(family)),
      fontResources: performance.getEntriesByType("resource").filter((entry) => /\.woff2($|\?)/.test(entry.name)).map((entry) => entry.name.replace(location.origin, "")),
    };
  });
  await page.screenshot({ path: `${output}/shared-${name}.png`, clip: { x: 0, y: 0, width: 1440, height: 160 }, animations: "disabled" });
  results.otherPages[name] = data;
  if (phase === "after") {
    // 首页专属内容作用域不得扩散；共享 Brand V1 作用域则应在共享 Header 页面生效。
    expect(data.hasHomeScope).toBe(false);
    expect(data.hasBrandScope).toBe(true);
    expect(data.navFont).toContain("Niu Island");
    expect(data.bodyFont).not.toContain("Niu Island");
    expect(data.navBubble?.height).toBe(44);
  }
  await context.close();
}

// 客户端导航：首页 → 账号 → 返回，Header 不得重新挂载，也不得重复登记访问。
{
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  track(page, "remount");
  const state = await prepare(page);
  await page.goto(`${base}/`, { waitUntil: "domcontentloaded", timeout: 180_000 });
  await page.getByRole("button", { name: "今日打卡" }).waitFor({ timeout: 180_000 });
  await page.waitForTimeout(1800);
  const before = state.visitorPosts;
  await page.locator(".nav-account-entry").click();
  await page.waitForURL("**/account", { timeout: 60_000 });
  await page.waitForTimeout(1500);
  const afterForward = state.visitorPosts;
  await page.goBack();
  await page.waitForTimeout(2000);
  const afterBack = state.visitorPosts;
  results.remount = { before, afterForward, afterBack, headerCount: await page.locator("header.site-header").count() };
  expect(afterForward).toBe(before);
  expect(afterBack).toBe(before);
  expect(results.remount.headerCount).toBe(1);
  await context.close();
}

// 空状态：无访问人数、无评论、未登录签到入口。
{
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  track(page, "empty");
  await prepare(page, { visitorsDisabled: true, commentsDisabled: true, guest: true });
  await page.goto(`${base}/`, { waitUntil: "domcontentloaded", timeout: 180_000 });
  await page.getByRole("button", { name: "今日打卡" }).waitFor({ timeout: 180_000 });
  await page.waitForTimeout(1500);
  const empty = await page.evaluate(() => ({
    visitorHidden: !document.querySelector(".visitor-banner"),
    danmakuItems: document.querySelectorAll(".moment-danmaku-item").length,
    checkinVisible: Boolean(document.querySelector(".home-checkin-pill")),
    overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
  }));
  await page.screenshot({ path: `${output}/empty-header.png`, clip: { x: 0, y: 0, width: 1440, height: 110 }, animations: "disabled" });
  await page.getByRole("button", { name: "今日打卡" }).click();
  const dialog = page.getByRole("dialog", { name: "邮箱登录" });
  await expect(dialog).toBeVisible();
  empty.guestDialog = await dialog.isVisible();
  results.emptyState = empty;
  await context.close();
}

// 减少动画：系统偏好下不得出现位移与位移动画。
{
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  const page = await context.newPage();
  track(page, "reduced");
  await prepare(page);
  await page.goto(`${base}/`, { waitUntil: "domcontentloaded", timeout: 180_000 });
  await page.getByRole("button", { name: "今日打卡" }).waitFor({ timeout: 180_000 });
  await page.waitForTimeout(1500);
  const trigger = page.locator(".main-nav > .nav-menu > .nav-menu-trigger").first();
  await trigger.hover();
  await page.waitForTimeout(300);
  const reduced = await page.evaluate(() => {
    const node = document.querySelector(".main-nav .nav-menu-trigger");
    const image = document.querySelector(".moment-replay-image");
    return {
      navTransform: new DOMMatrix(getComputedStyle(node).transform).m42,
      navTransition: getComputedStyle(node).transitionDuration,
      imageAnimation: image ? getComputedStyle(image).animationName : null,
      playButtonVisible: Boolean(document.querySelector(".moment-video-play")),
    };
  });
  results.reducedMotion = reduced;
  if (phase === "after") {
    expect(Math.abs(reduced.navTransform)).toBeLessThan(0.01);
    expect(reduced.imageAnimation).toBe("none");
  }
  await context.close();
}

await writeFile(`${output}/results-${phase}.json`, JSON.stringify(results, null, 2));
await browser.close();
console.log(JSON.stringify({
  phase,
  widths: Object.fromEntries(Object.entries(results.widths).map(([width, value]) => [width, {
    nav: value.navItems.map((item) => `${item.label}:${item.height}px`),
    headerHeight: value.header?.height,
    visitorHeight: value.visitor?.height ?? null,
    checkinHeight: value.checkinBox?.height ?? value.checkin?.height ?? null,
    accountWidth: value.account?.width ?? null,
    replayRadius: value.replay?.borderRadius,
    overflow: value.overflow,
    cls: value.cls,
    fontBytes: value.fontBytes,
    islandFaces: value.islandFaces?.length,
    platformFonts: value.platformFonts ? {
      nav: value.platformFonts.nav.map((font) => `${font.familyName}:${font.glyphCount}`),
      counter: value.platformFonts.counter.map((font) => `${font.familyName}:${font.glyphCount}`),
      fallback: value.platformFonts.fallback.map((font) => `${font.familyName}:${font.glyphCount}`),
    } : null,
  }])),
  otherPages: results.otherPages,
  emptyState: results.emptyState,
  reducedMotion: results.reducedMotion,
  errors: results.errors,
  hydration: results.hydration,
  consoleErrors: results.consoleErrors,
}, null, 2));
