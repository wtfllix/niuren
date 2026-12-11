import { chromium, expect } from "@playwright/test";
import { mkdir } from "node:fs/promises";

const baseURL = process.env.COMPANION_UI_URL || "http://127.0.0.1:4193";
const output = "/tmp/niuren-companion-ui";
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ headless: true });
const errors = [];
const original = "  导师开灯尼龙马！这是完整的超长弹幕，复制时不能截断或去掉前后空格。 " + "长长的弹幕内容".repeat(12) + "  ";
const user = { id: "companion-ui-user", publicNumber: 2600100, name: "牛棚里昵称非常非常非常长的一只小牛崽", avatarUrl: null,
  honor: { id: "checkin_7", label: "常来坐坐", type: "sticker", shape: "circle", imageUrl: "/images/account/honors/checkin_7-web-v1.webp" } };
const initialStats = { todayCompanionSeconds: 5194, totalCompanionSeconds: 138 * 3600 + 42 * 60, todayEarnedPoints: 86, lifetimeEarnedPoints: 8280, availablePoints: 8280 };
const broadcast = { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", companionSeconds: 5194 };
const roomWindows = () => ["1m", "5m", "10m"].map((window) => ({ window, from: "2026-10-10T03:50:00Z", to: "2026-10-10T04:00:00Z", totalMessages: 99999, dataComplete: true,
  items: Array.from({ length: 10 }, (_, index) => ({ rank: index + 1, content: index === 0 ? original : ["导师开灯尼龙马", "牛棚集合", "这波操作我看懂了", "你说得对", "牛牛别急", "再来一把", "好活当赏", "先喝口水", "今天又一起见面啦"][index - 1], messageCount: 18284 - index * 1337, share: .1 })) }));

async function fixture({ authenticated = false, status = "live", width = 360, scale = 1, failStats = false, checkedInToday = true, failCheckin = false, time = "2026-10-10T04:00:00Z" } = {}) {
  const context = await browser.newContext({ viewport: { width, height: 900 }, deviceScaleFactor: scale });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  page.on("pageerror", (error) => errors.push(error.message));
  const state = { authenticated, status, stats: { ...initialStats }, broadcast: { ...broadcast }, creationKeys: [], sequences: [], ends: [], topRequests: 0,
    windows: roomWindows(), failCreate: false, failHeartbeat: false, failTop: false, failStats, unauthorized: false,
    conflictAck: null, gate: null, topGate: null, activeHeartbeatRequests: 0, maxHeartbeatRequests: 0, earnedPoints: 0,
    checkinRequests: 0, checkedInToday, failCheckin };
  await page.clock.install({ time: new Date(time) });
  await page.clock.pauseAt(new Date(Date.parse(time) + 1000));
  await page.addInitScript(() => {
    window.__copied = [];
    window.__keepalive = [];
    const nativeFetch = window.fetch.bind(window);
    window.fetch = (url, options) => {
      if (options?.keepalive) window.__keepalive.push({ path: String(url), body: options.body, method: options.method });
      return nativeFetch(url, options);
    };
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (text) => { window.__copied.push(text); } } });
  });
  await page.route("**/api/v1/danmu/realtime-top-messages", async (route) => {
    state.topRequests++;
    if (state.topGate) await state.topGate;
    await route.fulfill({ status: state.failTop ? 503 : 200, json: state.failTop ? { error: "fixture" } : { asOf: "2026-10-10T04:00:00Z", generatedAt: "2026-10-10T04:00:00Z", windows: state.windows } });
  });
  await page.route("**/api/v1/companion/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/store")) return route.fulfill({ json: { products: [], categories: [], ownership: [], selectedCompanionId: "default", selectedCompanion: { id: "default", assets: { store: "/companion/cow/idle.png?v=3", active: "/companion/cow/active.png?v=3", sleep: "/companion/cow/sleep.png?v=3" } }, authenticated: state.authenticated, balance: state.stats.availablePoints } });
    if (path.endsWith("/stats")) return route.fulfill(state.failStats
      ? { status: 503, json: { error: "fixture" } }
      : { json: { user: state.authenticated ? user : null, stats: state.authenticated ? state.stats : null, broadcast: state.authenticated ? state.broadcast : null } });
    if (path.endsWith("/sessions")) {
      state.creationKeys.push(route.request().postDataJSON().creationKey);
      if (state.failCreate) { state.failCreate = false; return route.abort("failed"); }
      return route.fulfill({ json: { sessionId: "12345678-1234-4234-8234-123456789012", ackSeq: 0, endedAt: null, liveStatus: state.status, companionActive: state.status === "live", stats: state.stats, broadcast: state.broadcast } });
    }
    if (path.endsWith("/end")) { state.ends.push(route.request().postDataJSON()); return route.fulfill({ json: { endedAt: "2026-10-10T04:00:00Z" } }); }
    state.sequences.push(route.request().postDataJSON().seq);
    state.activeHeartbeatRequests++;
    state.maxHeartbeatRequests = Math.max(state.maxHeartbeatRequests, state.activeHeartbeatRequests);
    try {
      if (state.gate) await state.gate;
      if (state.failHeartbeat) { state.failHeartbeat = false; return await route.abort("failed"); }
      if (state.unauthorized) return await route.fulfill({ status: 401, json: { code: "COMPANION_AUTH_REQUIRED", error: "fixture" } });
      if (state.conflictAck !== null) return await route.fulfill({ status: 409, json: { code: "COMPANION_SEQ_CONFLICT", ackSeq: state.conflictAck, error: "fixture" } });
      await route.fulfill({ json: { sessionId: "12345678-1234-4234-8234-123456789012", ackSeq: state.sequences.at(-1), liveStatus: state.status,
        companionActive: state.status === "live", creditedSeconds: state.status === "live" ? 30 : 0, earnedPoints: state.earnedPoints, stats: state.stats, broadcast: state.broadcast } });
    } finally { state.activeHeartbeatRequests--; }
  });
  await page.route("**/api/account", (route) => route.fulfill({ json: { enabled: true, user: state.authenticated ? { ...user, email: "login-fixture@example.test" } : null, pending: [], revealNumber: false } }));
  await page.route("**/api/account/check-in", async route => {
    state.checkinRequests++;
    expect(route.request().method()).toBe("POST");
    expect(route.request().postDataJSON()).toEqual({});
    if (!state.authenticated) return route.fulfill({ status: 401, json: { error: "fixture" } });
    if (state.failCheckin) return route.fulfill({ status: 503, json: { error: "fixture" } });
    const newlyCheckedIn = !state.checkedInToday;
    state.checkedInToday = true;
    if (newlyCheckedIn) { state.stats.availablePoints += 10; state.stats.lifetimeEarnedPoints += 10; }
    return route.fulfill({ json: { ok: true, newlyCheckedIn, checkin: { checkedInToday: true, totalDays: 7, lastCheckinDate: "2026-10-10" }, newHonors: [],
      reward: { awardedPoints: newlyCheckedIn ? 10 : 0, rewardId: newlyCheckedIn ? "checkin-fixture" : null, availablePoints: state.stats.availablePoints } } });
  });
  await page.route("**/api/auth/email-otp/send-verification-otp", (route) => route.fulfill({ json: { success: true } }));
  await page.route("**/api/auth/sign-in/email-otp", (route) => { state.authenticated = true; return route.fulfill({ json: { success: true } }); });
  await page.route("**/api/announcements/current", () => { throw new Error("Companion must not poll announcements"); });
  await page.goto(`${baseURL}/companion`, { waitUntil: "networkidle", timeout: 60000 });
  await page.addStyleTag({ content: "nextjs-portal { display: none !important; }" });
  await expect(page.locator(".companion-header,.companion-brand")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "三千牛棚 · 直播伴侣" })).toHaveCount(0);
  await expect(page).toHaveTitle("直播伴侣｜三千牛棚");
  if (authenticated && !failStats) {
    await expect(page.locator(".companion-danmu-row")).toHaveCount(30);
    await expect(page.locator(".companion-danmu-row:visible")).toHaveCount(10);
    await expect(page.getByRole("tab", { name: "1 分钟", exact: true })).toHaveAttribute("aria-selected", "true");
  } else {
    await expect(page.getByRole("heading", { name: "登录后使用直播伴侣" })).toBeVisible();
    await expect(page.locator(".companion-danmu-row,.companion-tabs,.companion-cow,.companion-profile")).toHaveCount(0);
    expect(state.topRequests).toBe(0);
    expect(state.creationKeys).toHaveLength(0);
  }
  await expect(page.locator(".companion-ranking-heading,.companion-top-tag")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /展开更多|收起/ })).toHaveCount(0);
  await page.evaluate(() => document.fonts.ready);
  return { context, page, state };
}
async function tick(page, milliseconds) { await page.clock.runFor(milliseconds); await new Promise((resolve) => setTimeout(resolve, 30)); }
async function fit(page, width, height = 900) {
  await page.setViewportSize({ width, height });
  const layout = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, width: window.innerWidth,
    scrollHeight: document.documentElement.scrollHeight, height: window.innerHeight,
    cow: document.querySelector(".companion-cow").getBoundingClientRect().toJSON(),
    rankings: document.querySelector(".companion-rankings").getBoundingClientRect().toJSON(),
    profile: document.querySelector(".companion-profile").getBoundingClientRect().toJSON(),
    status: document.querySelector(".companion-status")?.getBoundingClientRect().toJSON(),
    name: document.querySelector(".companion-display-name strong")?.getBoundingClientRect().toJSON(),
    copy: [...document.querySelectorAll('.companion-ranking:not([hidden]) .companion-copy')].map((element) => { const box = element.getBoundingClientRect(); return { left: box.left, right: box.right, width: box.width }; }),
    content: document.querySelector(".companion-experience").getBoundingClientRect().toJSON() }));
  expect(layout.scroll).toBeLessThanOrEqual(width);
  expect(layout.scrollHeight).toBeLessThanOrEqual(height);
  expect(layout.cow.top).toBeGreaterThanOrEqual(0);
  expect(layout.cow.bottom).toBeLessThanOrEqual(height);
  await expect(page.locator(".companion-cow")).toBeInViewport({ ratio: 1 });
  expect(layout.cow.top - layout.rankings.bottom).toBeCloseTo(18, 0);
  expect(height - layout.cow.bottom).toBeCloseTo(20, 0);
  expect(Math.abs(layout.cow.x + layout.cow.width / 2 - width / 2)).toBeLessThan(1);
  await expect(page.locator(".companion-footnote")).toHaveCount(0);
  if (layout.status) {
    expect(layout.profile.height).toBeGreaterThanOrEqual(72);
    expect(layout.profile.height).toBeLessThanOrEqual(88);
    expect(layout.status.right).toBeLessThanOrEqual(width);
    expect(layout.name.right).toBeLessThanOrEqual(layout.status.left);
  }
  await expect(page.getByRole("tabpanel")).toHaveCount(1);
  expect(layout.copy.every((box) => box.left >= 0 && box.right <= width && box.width >= 28)).toBe(true);
  expect(await page.locator(".companion-danmu-text").evaluateAll((nodes) => nodes.every((node) => node.getBoundingClientRect().height <= parseFloat(getComputedStyle(node).lineHeight) * 2 + 1))).toBe(true);
  expect(layout.content.width).toBeLessThanOrEqual(400);
  if (width > 420) expect(Math.abs(layout.content.x + layout.content.width / 2 - width / 2)).toBeLessThan(1);
  await expect(page.locator(".site-header,.site-footer,.music-player")).toHaveCount(0);
}

try {
  // The development-only preview works without any browser/API login fixture.
  const previewContext = await browser.newContext({ viewport: { width: 360, height: 900 }, deviceScaleFactor: 1.25 });
  const previewPage = await previewContext.newPage();
  const previewRequests = [];
  previewPage.on("pageerror", (error) => errors.push(error.message));
  await previewPage.route("**/api/**", (route) => { previewRequests.push(route.request().url()); return route.abort(); });
  await previewPage.clock.install({ time: new Date("2026-10-13T04:00:00Z") });
  await previewPage.clock.pauseAt(new Date("2026-10-13T04:00:01Z"));
  await previewPage.goto(`${baseURL}/companion?preview=1`, { waitUntil: "networkidle" });
  await expect(previewPage.getByRole("heading", { name: "登录后使用直播伴侣" })).toHaveCount(0);
  await expect(previewPage.locator(".companion-display-name")).toContainText("预览（模拟）");
  await expect(previewPage.locator(".companion-danmu-row:visible")).toHaveCount(10);
  const previewCow = previewPage.locator(".companion-cow");
  const previewStoreEntry = previewPage.getByRole("button", { name: "公仔商店" });
  await expect(previewStoreEntry).toBeVisible();
  expect(await previewStoreEntry.evaluate((element) => element.parentElement.className)).toBe("companion-profile-actions");
  const previewEntryAnchor = await previewStoreEntry.boundingBox();
  const previewWorkspaceBounds = await previewPage.locator(".companion-experience").boundingBox();
  expect(previewEntryAnchor.x + previewEntryAnchor.width).toBeLessThan(previewWorkspaceBounds.x + previewWorkspaceBounds.width);
  const previewThemeBounds = await previewPage.locator(".companion-profile-actions .companion-theme-toggle").boundingBox();
  expect(Math.abs(previewThemeBounds.x - previewEntryAnchor.x - previewEntryAnchor.width - 3)).toBeLessThan(1);
  await expect(previewPage.locator(".companion-stage .companion-store-entry")).toHaveCount(0);
  await expect(previewStoreEntry.locator("svg")).toHaveClass(/lucide-shopping-bag/);
  await expect(previewCow).toHaveAttribute("data-state", "active");
  await previewPage.getByRole("tab", { name: "5 分钟", exact: true }).click();
  await expect(previewCow).toHaveAttribute("data-state", "active");
  await tick(previewPage, 700);
  await expect(previewCow).toHaveAttribute("data-state", "active");
  await tick(previewPage, 29_300);
  await expect(previewCow).toHaveAttribute("data-state", "sleep");
  expect(await previewStoreEntry.boundingBox()).toEqual(previewEntryAnchor);
  await previewCow.click();
  await expect(previewCow).toHaveAttribute("data-state", "active");
  expect(previewRequests).toEqual([]);
  await fit(previewPage, 360);
  await previewPage.screenshot({ path: `${output}/no-login-preview-125.png`, animations: "disabled" });
  await previewPage.route("**/api/v1/companion/store", (route) => {
    previewRequests.push(route.request().url());
    return route.fulfill({ json: { categories: [], products: [], ownership: [], balance: null, authenticated: false,
      selectedCompanionId: "default", selectedCompanion: { id: "default", assets: { store: "/companion/cow/idle.png?v=3", active: "/companion/cow/active.png?v=3", sleep: "/companion/cow/sleep.png?v=3" } } } });
  });
  await previewStoreEntry.click();
  await expect(previewPage.locator(".companion-store")).toBeVisible();
  await previewPage.getByRole("button", { name: "返回直播伴侣" }).click();
  await expect(previewStoreEntry).toBeVisible();
  expect(await previewStoreEntry.boundingBox()).toEqual(previewEntryAnchor);
  expect(previewRequests.every((url) => new URL(url).pathname === "/api/v1/companion/store")).toBe(true);
  await previewContext.close();
  console.log("Development preview passed: no login/no initial API requests, profile ShoppingBag/theme actions/open/return, real workspace/cow interactions, 125% scale.");

  for (const colorScheme of ["dark", "light"]) {
    const toastContext = await browser.newContext({ colorScheme, viewport: { width: 400, height: 768 }, deviceScaleFactor: 1.25 });
    const toastPage = await toastContext.newPage();
    const toastRequests = [];
    await toastPage.route("**/api/**", route => { toastRequests.push(route.request().url()); return route.abort(); });
    toastPage.on("pageerror", error => errors.push(error.message));
    await toastPage.goto(`${baseURL}/companion?preview=1&checkin=1`, { waitUntil: "networkidle" });
    await toastPage.addStyleTag({ content: "nextjs-portal{display:none!important}" });
    for (const size of [{ width: 400, height: 768 }, { width: 280, height: 480 }]) {
      await toastPage.setViewportSize(size);
      const toast = toastPage.locator(".companion-toast");
      await expect(toast).toHaveCount(1);
      await expect(toast).toHaveText("今日打卡完成+10 积分");
      const measure = () => toastPage.evaluate(() => Object.fromEntries([".companion-profile", ".companion-tabs", ".companion-rankings", ".companion-cow"].map(s => [s, document.querySelector(s).getBoundingClientRect().toJSON()])));
      const geometry = await measure();
      const layout = await toastPage.evaluate(() => {
        const toast = document.querySelector(".companion-toast");
        const card = document.querySelector(".companion-profile").getBoundingClientRect();
        const box = toast.getBoundingClientRect();
        const heading = document.querySelector(".companion-board-intro > span").getBoundingClientRect();
        return { gap: box.top - card.bottom, right: box.right - card.right, height: box.height,
          headingGap: box.left - heading.right, tabsGap: document.querySelector(".companion-tabs").getBoundingClientRect().top - box.bottom,
          cursor: getComputedStyle(toast).cursor, shadow: getComputedStyle(toast).boxShadow,
          reward: getComputedStyle(document.querySelector(".companion-toast-reward")).color,
          points: getComputedStyle(document.querySelector(".companion-point-value")).color };
      });
      expect(layout.gap).toBeGreaterThanOrEqual(0);
      expect(layout.gap).toBeLessThanOrEqual(9);
      expect(Math.abs(layout.right)).toBeLessThanOrEqual(1);
      expect(layout.height).toBe(32);
      expect(layout.headingGap).toBeGreaterThanOrEqual(4);
      expect(layout.tabsGap).toBeGreaterThanOrEqual(0);
      expect(layout.cursor).toBe("default");
      expect(layout.shadow).toBe("none");
      expect(layout.reward).toBe(layout.points);
      await expect(toastPage.getByTestId("available-points")).toHaveText("8280");
      await expect(toastPage.locator(".companion-point-gain")).toHaveCount(0);
      await toastPage.screenshot({ path: `${output}/toast-${colorScheme}-${size.width}-125.png`, animations: "disabled" });
      await toastPage.evaluate(() => document.querySelector(".companion-toast").remove());
      expect(await measure()).toEqual(geometry);
      await toastPage.reload({ waitUntil: "networkidle" });
      await toastPage.addStyleTag({ content: "nextjs-portal{display:none!important}" });
    }
    expect(toastRequests).toEqual([]);
    await toastContext.close();
  }
  console.log("Toast preview passed: same light/dark capsule, anchored to profile, clear of heading/tabs/cow, no layout change, +10 points sample only/no API.");

  const checkin = await fixture({ authenticated: true, checkedInToday: false });
  await tick(checkin.page, 1);
  await expect(checkin.page.locator(".companion-toast")).toHaveText("今日打卡完成+10 积分");
  await expect(checkin.page.locator(".companion-toast-reward")).toHaveText("+10 积分");
  await expect(checkin.page.getByTestId("available-points")).toHaveText("8290");
  expect(checkin.state.checkinRequests).toBe(1);
  await checkin.page.getByRole("tab", { name: "5 分钟", exact: true }).click();
  await tick(checkin.page, 180);
  await expect(checkin.page.locator(".companion-toast")).toHaveAttribute("data-phase", "hold");
  await tick(checkin.page, 2200);
  await expect(checkin.page.locator(".companion-toast")).toHaveAttribute("data-phase", "exit");
  await tick(checkin.page, 200);
  await expect(checkin.page.locator(".companion-toast")).toHaveCount(0);
  expect(checkin.state.checkinRequests).toBe(1);
  await checkin.page.reload({ waitUntil: "networkidle" });
  await tick(checkin.page, 1);
  await expect.poll(() => checkin.state.checkinRequests).toBe(2);
  await expect(checkin.page.locator(".companion-toast")).toHaveCount(0);
  await checkin.context.close();
  const checkinGuest = await fixture();
  await tick(checkinGuest.page, 3000);
  expect(checkinGuest.state.checkinRequests).toBe(0);
  await checkinGuest.context.close();
  const failedCheckin = await fixture({ authenticated: true, failCheckin: true });
  await tick(failedCheckin.page, 1);
  await expect(failedCheckin.page.locator(".companion-toast")).toHaveText("网页打卡暂未成功");
  await expect(failedCheckin.page.locator(".companion-danmu-row:visible")).toHaveCount(10);
  await expect(failedCheckin.page.getByTestId("available-points")).toHaveText("8280");
  await tick(failedCheckin.page, 3000);
  await expect(failedCheckin.page.locator(".companion-toast")).toHaveCount(0);
  await failedCheckin.context.close();
  console.log("Automatic webpage check-in passed: authenticated entry only, one POST, success toast/queue cleanup, already-checked silence, failure independent of companion.");

  // Visual activity is independent of heartbeat/accounting: two mounted images,
  // one inactivity timer, and no whole-image changes during awake interactions.
  const cowFixture = await fixture({ authenticated: true });
  const cowPage = cowFixture.page;
  const cow = cowPage.locator(".companion-cow");
  const visual = cowPage.locator(".cow-companion-visual");
  await cowPage.waitForFunction(() => [...document.querySelectorAll(".cow-companion-visual img")].every((image) => image.complete && image.naturalWidth === 1254 && image.naturalHeight === 1254));
  await expect(cow).toHaveAttribute("data-state", "active");
  await expect(visual).toHaveAttribute("data-state", "active");
  expect(await visual.locator("img").evaluateAll((images) => images.map((image) => ({ src: (() => { const url = new URL(image.getAttribute("src"), location.href); if (url.origin !== location.origin) throw new Error("Cow images must be same-origin"); return url.pathname + url.search; })(), alt: image.alt, hidden: image.getAttribute("aria-hidden"), loading: image.loading, fit: getComputedStyle(image).objectFit })))).toEqual(["active", "sleep"].map((file) => ({ src: `/companion/cow/${file}.png?v=3`, alt: "", hidden: "true", loading: "eager", fit: "contain" })));
  const cowLayout = async () => ({ region: await cow.boundingBox(), visual: await visual.boundingBox(), rankings: await cowPage.locator(".companion-rankings").boundingBox() });
  const initialCowLayout = await cowLayout();
  const awakeSource = await visual.locator("img.is-current").getAttribute("src");
  await cowPage.evaluate(() => {
    window.__cowStates = [];
    new MutationObserver(records => {
      for (const record of records) if (record.attributeName === "data-state") window.__cowStates.push(record.target.getAttribute("data-state"));
    }).observe(document.querySelector(".companion-cow"), { attributes: true });
  });
  const topBeforeCowClick = cowFixture.state.topRequests;
  await cowPage.getByRole("tab", { name: "5 分钟", exact: true }).click();
  expect(cowFixture.state.topRequests).toBe(topBeforeCowClick);
  for (let i = 0; i < 4; i++) {
    await tick(cowPage, 10_000);
    await cowPage.keyboard.press("Shift");
    await cowPage.mouse.move(20 + i, 20);
    await expect(cow).toHaveAttribute("data-state", "active");
    expect(await visual.locator("img.is-current").getAttribute("src")).toBe(awakeSource);
    expect(await cowLayout()).toEqual(initialCowLayout);
  }
  await tick(cowPage, 29_999);
  await expect(cow).toHaveAttribute("data-state", "active");
  await tick(cowPage, 1);
  await expect(cow).toHaveAttribute("data-state", "sleep");
  await expect(visual).toHaveAttribute("data-state", "sleep");
  expect(await cowLayout()).toEqual(initialCowLayout);
  // Each existing browser interaction wakes the same active image and resets sleep.
  for (const event of ["pointermove", "pointerdown", "keydown", "touchstart", "scroll", "click", "visibilitychange"]) {
    await cowPage.evaluate(event => {
      const target = event === "visibilitychange" ? document : window;
      target.dispatchEvent(new Event(event));
    }, event);
    await expect(cow).toHaveAttribute("data-state", "active");
    await expect(visual).toHaveAttribute("data-state", "active");
    expect(await visual.locator("img.is-current").getAttribute("src")).toBe(awakeSource);
    await tick(cowPage, 30_000);
    await expect(cow).toHaveAttribute("data-state", "sleep");
  }
  await cowPage.getByRole("tabpanel").locator("ol").evaluate(list => { list.scrollTop = list.scrollHeight; });
  await expect(cow).toHaveAttribute("data-state", "active");
  await cowPage.getByRole("tabpanel").locator(".companion-copy").last().click();
  expect(await cowPage.evaluate(() => window.__copied.at(-1))).toBe("今天又一起见面啦");
  await cowPage.getByRole("tab", { name: "1 分钟", exact: true }).focus();
  await cowPage.keyboard.press("ArrowRight");
  await expect(cow).toHaveAttribute("data-state", "active");
  await cowPage.screenshot({ path: `${output}/cow-active-360.png`, animations: "disabled" });
  await tick(cowPage, 30_000);
  await cowPage.screenshot({ path: `${output}/cow-sleep-360.png`, animations: "disabled" });
  await expect(cow).toHaveAttribute("data-state", "sleep");
  await cow.click();
  await cowPage.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true })));
  await tick(cowPage, 30_000);
  await expect(cow).toHaveAttribute("data-state", "active"); // Navigation clears the visual timer.
  await cowPage.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
  await expect(cow).toHaveAttribute("data-state", "active");
  await tick(cowPage, 30_000);
  await expect(cow).toHaveAttribute("data-state", "sleep");
  expect((await cowPage.evaluate(() => window.__cowStates)).every(state => state === "active" || state === "sleep")).toBe(true);
  // Expiry unmounts listeners and cancels sleep; relogin starts awake.
  await cow.click();
  cowFixture.state.authenticated = false;
  cowFixture.state.unauthorized = true;
  await cowPage.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(cow).toHaveCount(0);
  await tick(cowPage, 30_000);
  await expect(cow).toHaveCount(0);
  cowFixture.state.authenticated = true;
  cowFixture.state.unauthorized = false;
  await cowPage.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(cow).toHaveAttribute("data-state", "active");
  await cowFixture.context.close();
  console.log("Cow passed: active/sleep only; 30s inactivity, pointer/keyboard/touch/scroll/visibility wake, sustained activity keeps the same image, cleanup/bfcache/relogin, stable frame and copy.");

  const midnight = await fixture({ authenticated: true, time: "2026-10-10T15:59:50Z" });
  await tick(midnight.page, 20_000);
  await expect(midnight.page.getByTestId("broadcast-duration")).toHaveText("本场已经一起待了 1 小时 26 分钟");
  await midnight.page.reload({ waitUntil: "networkidle" });
  await expect(midnight.page.getByTestId("broadcast-duration")).toHaveText("本场已经一起待了 1 小时 26 分钟");
  midnight.state.broadcast = { id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", companionSeconds: 0 };
  await tick(midnight.page, 30_000);
  await expect(midnight.page.getByTestId("broadcast-duration")).toHaveText("本场刚刚开始陪伴");
  await midnight.context.close();

  // Point feedback is driven by authoritative increases, with one replaceable
  // animation, stable four-digit geometry, and clean DOM after completion.
  const points = await fixture({ authenticated: true });
  await fit(points.page, 360);
  const pointLayout = () => points.page.evaluate(() => Object.fromEntries([
    ".companion-profile", ".companion-points", ".companion-points-label", ".companion-point-value", ".companion-status", ".companion-user-caption", ".companion-board-intro",
  ].map((selector) => {
    const box = document.querySelector(selector).getBoundingClientRect();
    return [selector, { x: box.x, y: box.y, width: box.width, height: box.height }];
  })));
  const originalLayout = await pointLayout();
  expect(originalLayout[".companion-profile"].y).toBeLessThanOrEqual(12);
  async function updatePoints(value, delta = 0) {
    points.state.stats.availablePoints = value;
    points.state.stats.lifetimeEarnedPoints += delta;
    points.state.earnedPoints = delta;
    // Exercise the existing recovery heartbeat without changing its cadence.
    await points.page.evaluate(() => window.dispatchEvent(new Event("online")));
    await expect(points.page.getByTestId("available-points")).toHaveText(String(value));
  }
  for (const value of [9, 10, 99, 100, 999, 1000, 9999]) {
    await updatePoints(value);
    expect(await pointLayout()).toEqual(originalLayout);
    await expect(points.page.locator(".companion-point-gain")).toHaveCount(0);
  }
  for (const [before, after] of [[9, 10], [99, 100], [999, 1000]]) {
    await updatePoints(before);
    await updatePoints(after, 1);
    await expect(points.page.locator(".companion-point-gain")).toHaveText("+1");
    expect(await pointLayout()).toEqual(originalLayout);
    await expect(points.page.locator(".companion-point-gain")).toHaveCount(0);
  }
  await updatePoints(36);
  for (const [value, delta] of [[37, 1], [39, 2], [42, 3], [45, 3]]) {
    await updatePoints(value, delta);
    await expect(points.page.locator(".companion-point-gain")).toHaveCount(1);
    await expect(points.page.locator(".companion-point-gain")).toHaveText(`+${delta}`);
    await expect(points.page.locator(".companion-point-number")).toHaveClass(/is-increasing/);
    expect(await pointLayout()).toEqual(originalLayout);
    // Let the CSS animation advance briefly; the next update replaces it.
    await points.page.waitForTimeout(60);
  }
  await expect(points.page.locator(".companion-point-gain")).toHaveCount(0);
  await expect(points.page.locator(".companion-point-number")).not.toHaveClass(/is-increasing/);
  await updatePoints(45); // Repeat a snapshot; never replay its reward.
  await expect(points.page.locator(".companion-point-gain")).toHaveCount(0);
  await updatePoints(44); // Spending/negative changes must not look like earning.
  await expect(points.page.locator(".companion-point-gain")).toHaveCount(0);
  await points.page.emulateMedia({ reducedMotion: "reduce" });
  await updatePoints(46, 2);
  await expect(points.page.locator(".companion-point-gain")).toHaveCount(0);
  await points.page.emulateMedia({ reducedMotion: "no-preference" });
  await points.page.screenshot({ path: `${output}/points-360.png`, animations: "disabled" });
  await expect(points.page.locator(".companion-status")).toContainText("陪伴中");
  await expect(points.page.getByTestId("broadcast-duration")).toContainText("本场已经一起待了");
  await expect(points.page.locator(".companion-danmu-row:visible")).toHaveCount(10);
  await points.context.close();

  // Guests see only the login gate; opening/closing the dialog does not start work.
  const guest = await fixture();
  const { page, state } = guest;
  await tick(page, 30_000);
  expect(state.topRequests).toBe(0);
  expect(state.creationKeys).toHaveLength(0);
  expect(state.sequences).toHaveLength(0);
  for (const width of [280, 320, 360, 420, 1440]) {
    for (const height of [480, 900]) {
      await page.setViewportSize({ width, height });
      await expect(page.getByRole("button", { name: "登录", exact: true })).toBeInViewport({ ratio: 1 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    }
  }
  await page.screenshot({ path: `${output}/guest-1440.png`, fullPage: true, animations: "disabled" });
  await page.getByRole("button", { name: "登录", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "邮箱登录" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "关闭" }).click();
  await expect(page.getByRole("heading", { name: "登录后使用直播伴侣" })).toBeVisible();
  expect(state.topRequests).toBe(0);
  // Reuse the real email login dialog; its normal reload opens the workspace.
  await page.getByRole("button", { name: "登录", exact: true }).click();
  await dialog.getByLabel("邮箱", { exact: true }).fill("login-fixture@example.test");
  await dialog.getByRole("button", { name: "发送验证码" }).click();
  await page.getByLabel("六位验证码").fill("123456");
  await page.getByRole("button", { name: "验证并登录" }).click();
  await expect(page.locator(".companion-status")).toContainText("陪伴中");
  await expect(page.locator(".companion-danmu-row")).toHaveCount(30);
  await expect(page.locator(".companion-access")).toHaveCount(0);
  expect(state.creationKeys).toHaveLength(1);
  // One visible Top 10 with accessible tabs, container scrolling and original copy.
  expect(await page.locator("[data-window]").evaluateAll((nodes) => nodes.map((node) => node.dataset.window))).toEqual(["1m", "5m", "10m"]);
  const one = page.locator('[data-window="1m"]');
  const beforeSwitch = state.topRequests;
  await expect(one.locator("li")).toHaveCount(10);
  await expect(page.getByRole("button", { name: /展开更多|收起/ })).toHaveCount(0);
  await expect(page.locator('[data-window="5m"] li')).toHaveCount(10);
  await expect(page.locator('[data-window="10m"] li')).toHaveCount(10);
  await page.getByRole("tab", { name: "5 分钟", exact: true }).click();
  await expect(page.locator(".companion-danmu-row:visible")).toHaveCount(10);
  await page.getByRole("tab", { name: "1 分钟", exact: true }).click();
  await expect(one).toBeVisible();
  expect(state.topRequests).toBe(beforeSwitch);
  // Arrow keys, Home and End move selection and focus without a fetch.
  await page.getByRole("tab", { name: "1 分钟", exact: true }).press("ArrowLeft");
  await expect(page.getByRole("tab", { name: "10 分钟", exact: true })).toBeFocused();
  await page.getByRole("tab", { name: "10 分钟", exact: true }).press("Home");
  await expect(page.getByRole("tab", { name: "1 分钟", exact: true })).toBeFocused();
  await page.getByRole("tab", { name: "1 分钟", exact: true }).press("ArrowRight");
  await expect(page.getByRole("tab", { name: "5 分钟", exact: true })).toBeFocused();
  await page.getByRole("tab", { name: "5 分钟", exact: true }).press("End");
  await expect(page.getByRole("tab", { name: "10 分钟", exact: true })).toBeFocused();
  await page.getByRole("tab", { name: "1 分钟", exact: true }).click();
  expect(state.topRequests).toBe(beforeSwitch);
  await one.locator(".companion-danmu-content").first().click();
  expect(await page.evaluate(() => window.__copied.at(-1))).toBe(original);
  await expect(one.locator("li").first()).toHaveClass(/is-copied/);
  await tick(page, 1400);
  await expect(one.locator("li").first()).not.toHaveClass(/is-copied/);
  await page.evaluate(() => { navigator.clipboard.writeText = async () => { throw new Error("denied"); }; });
  await one.getByRole("button", { name: "复制弹幕", exact: true }).first().click();
  await expect(page.getByText("复制失败，请手动选择文本")).toBeVisible();
  await expect(page.getByRole("textbox", { name: "手动复制完整弹幕" })).toHaveValue(original);
  await expect(page.getByRole("button", { name: /发送|填入/ })).toHaveCount(0);
  for (const width of [280, 320, 360, 420, 1440]) await fit(page, width);
  await page.screenshot({ path: `${output}/logged-in-1440.png`, fullPage: true, animations: "disabled" });
  await expect(one.locator("li")).toHaveCount(10);
  state.failTop = true;
  await tick(page, 2000);
  await expect(page.getByText("更新暂时中断")).toBeVisible();
  await expect(page.locator(".companion-danmu-row")).toHaveCount(30);
  state.failTop = false;
  state.windows = state.windows.filter((window) => window.window !== "5m");
  await tick(page, 2000);
  await page.getByRole("tab", { name: "5 分钟", exact: true }).click();
  await expect(page.locator('[data-window="5m"]')).toContainText("暂时没有热门弹幕");
  await expect(page.getByRole("tabpanel")).toContainText("暂时没有热门弹幕");
  await page.getByRole("tab", { name: "1 分钟", exact: true }).click();
  await expect(one.locator("li")).toHaveCount(10);
  await guest.context.close();

  // An identity lookup failure must keep the gate closed; retry can recover.
  const identityFailure = await fixture({ authenticated: true, failStats: true });
  await expect(identityFailure.page.getByText("暂时无法读取陪伴信息，请重试。")).toBeVisible();
  await tick(identityFailure.page, 30_000);
  expect(identityFailure.state.topRequests).toBe(0);
  expect(identityFailure.state.creationKeys).toHaveLength(0);
  identityFailure.state.failStats = false;
  await identityFailure.page.getByRole("button", { name: "重试", exact: true }).click();
  await expect(identityFailure.page.locator(".companion-status")).toContainText("陪伴中");
  await expect(identityFailure.page.locator(".companion-danmu-row")).toHaveCount(30);
  await identityFailure.context.close();

  // Logged-in states and every requested width, including long names/counts.
  for (const scale of [1, 1.25]) {
  for (const status of ["live", "offline", "unknown"]) {
    const value = await fixture({ authenticated: true, status, scale });
    if (status === "unknown") await expect(value.page.locator(".companion-status")).toHaveCount(0);
    else await expect(value.page.locator(".companion-status")).toContainText({ live: "陪伴中", offline: "等待开播" }[status]);
    await expect(value.page.getByLabel("常来坐坐", { exact: true })).toHaveCount(1);
    await expect(value.page.getByTestId("available-points")).toHaveText("8280");
    await expect(value.page.locator(".companion-point-gain")).toHaveCount(0);
    await expect(value.page.locator(".companion-profile")).not.toContainText(/NIU|累计陪伴|今日获得|00:00:00/);
    await expect(value.page.locator(".companion-cow")).toHaveText("");
    await expect(value.page.locator(".companion-cow-title,.companion-cow-detail")).toHaveCount(0);
    await expect(value.page.locator(".companion-footnote")).toHaveCount(0);
    await expect(value.page.locator(".companion-header .companion-status")).toHaveCount(0);
    await expect(value.page.locator(".companion-rank").first()).toHaveText("01");
    await tick(value.page, 3000);
    await expect(value.page.getByTestId("broadcast-duration")).toHaveText("本场已经一起待了 1 小时 26 分钟");
    for (const width of [280, 320, 360, 420, 1440]) {
      await fit(value.page, width);
      await value.page.screenshot({ path: `${output}/${status}-${width}${scale === 1 ? "" : "-125"}.png`, fullPage: true, animations: "disabled" });
    }
    for (const minutes of [1, 5, 10]) {
      await value.page.getByRole("tab", { name: `${minutes} 分钟`, exact: true }).click();
      await expect(value.page.locator(".companion-danmu-row:visible")).toHaveCount(10);
    }
    await expect(value.page.locator(".companion-danmu-row")).toHaveCount(30);
    for (const width of [280, 320, 360, 420, 1440]) {
      for (const height of [480, 600, 900]) await fit(value.page, width, height);
    }
    await fit(value.page, 360, 600);
    const cowBeforeScroll = await value.page.locator(".companion-cow").boundingBox();
    await value.page.getByRole("tabpanel").locator("ol").evaluate((list) => { list.scrollTop = list.scrollHeight; });
    await expect(value.page.getByRole("tabpanel").locator("li").last()).toBeInViewport();
    expect(await value.page.locator(".companion-cow").boundingBox()).toEqual(cowBeforeScroll);
    await value.page.screenshot({ path: `${output}/${status}-360-short-scrolled${scale === 1 ? "" : "-125"}.png`, fullPage: true, animations: "disabled" });
    await value.context.close();
  }
  }

  const presence = await fixture({ authenticated: true });
  // Freeze UI rankings when hidden; heartbeat still runs.
  await presence.page.evaluate(() => { Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" }); document.dispatchEvent(new Event("visibilitychange")); });
  const topBeforeHidden = presence.state.topRequests;
  await tick(presence.page, 29_999);
  expect(presence.state.sequences).toHaveLength(0);
  await tick(presence.page, 1);
  await expect.poll(() => presence.state.sequences).toEqual([1]);
  expect(presence.state.topRequests).toBe(topBeforeHidden);
  presence.state.earnedPoints = 2;
  presence.state.stats.availablePoints += 2;
  presence.state.stats.lifetimeEarnedPoints += 2;
  await presence.page.evaluate(() => { Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" }); document.dispatchEvent(new Event("visibilitychange")); });
  await expect.poll(() => presence.state.topRequests).toBe(topBeforeHidden + 1);
  // Persisted pagehide must not end the session; page close/navigation should.
  await presence.page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true })));
  expect(presence.state.ends).toHaveLength(0);
  expect(await presence.page.evaluate(() => window.__keepalive.length)).toBe(0);
  presence.state.failHeartbeat = true;
  await tick(presence.page, 30_000);
  await expect.poll(() => presence.state.sequences).toEqual([1, 2]);
  await tick(presence.page, 5000);
  await expect.poll(() => presence.state.sequences).toEqual([1, 2, 2]);
  await expect(presence.page.locator(".companion-point-gain")).toHaveText("+2");
  await expect(presence.page.getByTestId("available-points")).toHaveText("8282");
  presence.state.earnedPoints = 0;
  await tick(presence.page, 1800);
  await expect(presence.page.locator(".companion-point-gain")).toHaveCount(0);
  expect(presence.state.maxHeartbeatRequests).toBe(1);
  presence.state.conflictAck = 7;
  await tick(presence.page, 23_200);
  await expect.poll(() => presence.state.sequences.at(-1)).toBe(3);
  presence.state.conflictAck = null;
  await tick(presence.page, 5000);
  await expect.poll(() => presence.state.sequences.at(-1)).toBe(8);
  presence.state.unauthorized = true;
  presence.state.authenticated = false;
  await tick(presence.page, 25_000);
  await expect(presence.page.getByRole("heading", { name: "登录后使用直播伴侣" })).toBeVisible();
  await expect(presence.page.locator(".companion-danmu-row,.companion-tabs,.companion-cow,.companion-profile")).toHaveCount(0);
  const seqsAfterLogout = presence.state.sequences.length;
  const topAfterLogout = presence.state.topRequests;
  await tick(presence.page, 30_000);
  expect(presence.state.sequences.length).toBe(seqsAfterLogout);
  expect(presence.state.topRequests).toBe(topAfterLogout);
  await presence.context.close();

  const retry = await fixture();
  retry.state.authenticated = true; retry.state.failCreate = true;
  await retry.page.reload({ waitUntil: "networkidle" });
  await tick(retry.page, 5000);
  await expect(retry.page.locator(".companion-status")).toContainText("陪伴中");
  expect(retry.state.creationKeys).toHaveLength(2);
  expect(new Set(retry.state.creationKeys).size).toBe(1);
  await retry.page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: false })));
  await expect.poll(() => retry.page.evaluate(() => window.__keepalive.length)).toBe(1);
  expect(await retry.page.evaluate(() => window.__keepalive[0])).toEqual({ path: "/api/v1/companion/sessions/12345678-1234-4234-8234-123456789012/end", method: "POST", body: "{}" });
  await retry.context.close();

  expect(errors).toEqual([]);
  console.log(`Companion UI passed: active/sleep states/preload/activity/cleanup/stable enlarged frame/18px gap/20px bottom/no footer, login-only gate/no guest polling, real login, identity failure/retry, expiry clears workspace/stops polling, compact identity/natural time, LIVE/OFFLINE/UNKNOWN, 100%/125% device scale, 280/320/360/420/1440px, 480/600/900px heights, tabs/keyboard, Top 10 container scrolling/no expand, full copy, persistent points/real +N/restarts/700ms cleanup/stable digit widths/reduced motion, retry/seq, hidden polling/presence, bfcache/end. Screenshots: ${output}`);
} finally { await browser.close(); }
