import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright";

const BASE_URL = process.env.V15_TRANSITION_URL || "http://127.0.0.1:3100";
const OUTPUT_DIR = path.resolve("artifacts/v15-stage2");

const MOCK_HONORS = {
  owned: [
    { id: "first_resident", unlockedAt: "2026-09-12T08:00:00.000Z", source: "signup" },
    { id: "checkin_7", unlockedAt: "2026-09-20T08:00:00.000Z", source: "checkin" },
    { id: "checkin_100", unlockedAt: "2026-11-10T08:00:00.000Z", source: "checkin" },
    { id: "event_mwund6pf", unlockedAt: "2026-11-21T08:00:00.000Z", source: "event" },
  ],
  display: ["first_resident", "checkin_7", "checkin_100", "event_mwund6pf"],
  collection: [
    {
      id: "first_resident",
      label: "正式入住",
      english: "RESIDENT",
      type: "sticker",
      shape: "square",
      imageUrl: "/images/account/honors/first_resident-web-v1.webp",
      owned: true,
      unlockedAt: "2026-09-12T08:00:00.000Z",
      unlockDescription: "正式注册成为三千牛棚居民",
      secret: false,
      progress: null,
    },
    {
      id: "checkin_7",
      label: "常来坐坐",
      english: "REGULAR VISITOR",
      type: "sticker",
      shape: "circle",
      imageUrl: "/images/account/honors/checkin_7-web-v1.webp",
      owned: true,
      unlockedAt: "2026-09-20T08:00:00.000Z",
      unlockDescription: "累计打卡 7 天",
      secret: false,
      progress: null,
    },
    {
      id: "checkin_100",
      label: "百日相伴",
      english: "100 DAYS TOGETHER",
      type: "sticker",
      shape: "circle",
      imageUrl: "/images/account/honors/checkin_100-web-v1.webp",
      owned: true,
      unlockedAt: "2026-11-10T08:00:00.000Z",
      unlockDescription: "累计打卡 100 天",
      secret: false,
      progress: null,
    },
    {
      id: "event_mwund6pf",
      label: "牛牛传媒 · 长公主首秀",
      english: "2026.11.20",
      type: "sticker",
      shape: "circle",
      imageUrl: "/images/account/honors/events/event_mwund6pf.webp",
      owned: true,
      unlockedAt: "2026-11-21T08:00:00.000Z",
      unlockDescription: "长公主首秀 · 活动纪念",
      secret: false,
      progress: null,
    },
  ],
};

async function mockApis(page, { loggedIn = true, hasHonors = true } = {}) {
  await page.route("**/api/v1/visitors", (route) =>
    route.fulfill({ json: { enabled: true, count: 1688 } }),
  );
  await page.route("**/api/account/check-in", (route) =>
    route.fulfill({
      json: {
        ok: true,
        checkin: { checkedInToday: true, totalDays: 14, lastCheckinDate: "2026-12-08" },
      },
    }),
  );
  await page.route("**/api/community/status", (route) =>
    route.fulfill({ json: { enabled: true } }),
  );
  await page.route("**/api/announcements/current", (route) =>
    route.fulfill({ json: { announcement: null } }),
  );
  await page.route("**/api/v1/comments", (route) =>
    route.fulfill({ json: { enabled: true, comments: [] } }),
  );
  await page.route("**/api/account", (route) => {
    if (!loggedIn) {
      return route.fulfill({ json: { enabled: true, user: null } });
    }
    return route.fulfill({
      json: {
        enabled: true,
        user: {
          id: "u_v15_s2",
          name: "三千小牛测试",
          email: "test@niu123.net",
          publicNumber: 2600888,
          avatarUrl: null,
        },
        residentStatus: { totalDays: 14 },
        honors: hasHonors
          ? MOCK_HONORS
          : { owned: [], display: [], collection: [] },
      },
    });
  });
}

async function measureDashboard(page) {
  return page.evaluate(() => {
    const box = (sel) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return {
        x: Math.round(r.left * 10) / 10,
        y: Math.round(r.top * 10) / 10,
        w: Math.round(r.width * 10) / 10,
        h: Math.round(r.height * 10) / 10,
        bottom: Math.round(r.bottom * 10) / 10,
        right: Math.round(r.right * 10) / 10,
      };
    };
    const footerSlot = document.querySelector("[data-rt-footer-slot]");
    return {
      viewport: { w: window.innerWidth, h: window.innerHeight },
      scrollHeight: document.documentElement.scrollHeight,
      clientHeight: document.documentElement.clientHeight,
      overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth,
      overflowY: document.documentElement.scrollHeight > window.innerHeight + 2,
      footerDisplay: footerSlot ? getComputedStyle(footerSlot).display : null,
      header: box(".site-header"),
      welcome: box(".home-dash-welcome"),
      timeMachine: box(".home-dash-time-machine"),
      cinema: box(".home-dash-cinema"),
      quick: box(".home-dash-quick"),
      carousel: box(".home-dash-carousel"),
      dynamics: box(".home-dash-dynamics"),
      honors: box(".home-dash-honors"),
      weekly: box(".home-dash-weekly"),
      meadowFooter: box(".home-meadow-footer"),
      musicPlayer: box(".music-player"),
      honorCountRendered: document.querySelectorAll(".home-honor-item").length,
      hasSampleTag: Boolean(document.querySelector(".home-honors-sample-tag")),
      hudVisible: Boolean(document.querySelector("[data-rt-hud]")),
      h1Font: getComputedStyle(document.querySelector("#home-title")).fontFamily,
    };
  });
}

async function readRT(page) {
  return page.evaluate(() => {
    const host = document.querySelector("[data-rt-host]");
    const stage = document.querySelector("[data-rt-stage]");
    const headerSlot = document.querySelector("[data-rt-header-slot]");
    const music = document.querySelector(".music-player")?.getBoundingClientRect();
    return {
      pathname: window.location.pathname,
      mode: host?.getAttribute("data-rt-mode"),
      phase: host?.getAttribute("data-rt-phase"),
      progress: Number(host?.getAttribute("data-rt-progress") ?? "0"),
      direction: host?.getAttribute("data-rt-direction"),
      clipPath: stage ? stage.style.clipPath : "",
      hudCount: document.querySelectorAll("[data-rt-hud]").length,
      headerHeight: headerSlot ? Math.round(headerSlot.getBoundingClientRect().height) : null,
      headerInert: headerSlot ? Boolean(headerSlot.inert) : null,
      musicBox: music ? { right: Math.round(window.innerWidth - music.right), bottom: Math.round(window.innerHeight - music.bottom) } : null,
      spaAlive: Boolean(window.__spaAlive),
      headerSame: document.querySelector(".site-header") === window.__headerNode,
      musicSame: document.querySelector(".music-player") === window.__musicNode,
    };
  });
}

async function scrubToProgress(page, target, direction = 1, maxSteps = 45) {
  for (let i = 0; i < maxSteps; i += 1) {
    const st = await readRT(page);
    if (direction > 0 && st.progress >= target) return st;
    if (direction < 0 && st.progress <= target) return st;
    await page.mouse.wheel(0, direction * 48);
    await page.waitForTimeout(35);
  }
  return readRT(page);
}

await fs.mkdir(OUTPUT_DIR, { recursive: true });
const browser = await chromium.launch({ headless: true });
const report = {
  metrics1440: {},
  transitionLog: [],
  viewports: {},
  checks: {},
  errors: [],
};

try {
  // 1. 1440x810 Guest, Logged-in with honors, Logged-in without honors
  for (const [label, opts] of [
    ["guest", { loggedIn: false, hasHonors: false }],
    ["logged-in-honors", { loggedIn: true, hasHonors: true }],
    ["logged-in-no-honors", { loggedIn: true, hasHonors: false }],
  ]) {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 810 } });
    const page = await ctx.newPage();
    page.on("pageerror", (e) => report.errors.push(`${label}: ${e.message}`));
    await mockApis(page, opts);
    await page.addInitScript(() => {
      window.sessionStorage.setItem("niuren-home-login-prompt-dismissed", "1");
    });
    await page.goto(`${BASE_URL}/`, { waitUntil: "domcontentloaded" });
    await page.locator(".home-meadow-footer").waitFor({ state: "visible", timeout: 10000 });
    if (opts.loggedIn) {
      await page.locator(".home-welcome-name").waitFor({ state: "visible", timeout: 10000 });
    } else {
      await page.locator(".home-honors-sample-tag").waitFor({ state: "visible", timeout: 10000 });
    }
    await page.waitForTimeout(350);

    const m = await measureDashboard(page);
    assert.equal(m.overflowX, false, `${label}: horizontal overflow`);
    assert.equal(m.footerDisplay, "none", `${label}: traditional SiteFooter must be hidden on desktop /`);
    assert.equal(m.hudVisible, false, `${label}: debug HUD must be hidden in normal UI`);
    assert(
      Math.abs(m.dynamics.x - m.quick.x) <= 1.5,
      `${label}: dynamics.x(${m.dynamics.x}) != quick.x(${m.quick.x})`,
    );
    assert(
      Math.abs(m.weekly.right - m.carousel.right) <= 1.5,
      `${label}: weekly.right(${m.weekly.right}) != carousel.right(${m.carousel.right})`,
    );
    assert(
      Math.abs(m.dynamics.h - m.honors.h) <= 1.5 && Math.abs(m.honors.h - m.weekly.h) <= 1.5,
      `${label}: bottom 3 cards must be equal height (${m.dynamics.h}, ${m.honors.h}, ${m.weekly.h})`,
    );
    assert(
      m.meadowFooter.bottom <= 810.5,
      `${label}: 1440x810 must fit entire Dashboard + meadow footer (bottom=${m.meadowFooter.bottom}, scrollHeight=${m.scrollHeight})`,
    );
    if (label === "logged-in-honors") {
      assert.equal(m.honorCountRendered, 3, "Home honors card must cap visible honors at 3");
    }
    if (label === "guest") {
      assert.equal(m.hasSampleTag, true, "Guest honors card must clearly show 荣誉示意 tag");
      assert.equal(m.honorCountRendered, 3, "Guest honors sample must show 3 decorative samples");
    }

    await page.screenshot({ path: path.join(OUTPUT_DIR, `v2-1440x810-${label}.png`) });
    report.metrics1440[label] = m;
    await ctx.close();
  }

  // 2. Frame-by-frame transition (0%, 15%, 34%, 35%, 36%, 65%, 83%, 100% + pause + reverse)
  {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 810 } });
    const page = await ctx.newPage();
    page.on("pageerror", (e) => report.errors.push(`frames: ${e.message}`));
    await mockApis(page, { loggedIn: true, hasHonors: true });
    await page.addInitScript(() => {
      window.sessionStorage.setItem("niuren-home-login-prompt-dismissed", "1");
    });

    await page.goto(`${BASE_URL}/`, { waitUntil: "domcontentloaded" });
    await page.locator(".home-welcome-name").waitFor({ state: "visible", timeout: 10000 });
    await page.waitForTimeout(350);
    await page.evaluate(() => {
      window.__spaAlive = true;
      window.__headerNode = document.querySelector(".site-header");
      window.__musicNode = document.querySelector(".music-player");
    });
    await page.mouse.move(720, 420);

    const f0 = await readRT(page);
    report.transitionLog.push({ step: "00%", ...f0 });
    await page.screenshot({ path: path.join(OUTPUT_DIR, "frame-00pct.png") });
    const homeMusicBox = f0.musicBox;

    const f15 = await scrubToProgress(page, 0.14, 1);
    await page.waitForTimeout(350);
    const f15Paused = await readRT(page);
    assert.equal(f15Paused.hudCount, 0, "HUD must not appear in normal UI");
    assert(Math.abs(f15Paused.progress - f15.progress) < 0.04, "Must stay paused when scrolling stops");
    report.transitionLog.push({ step: "15%", ...f15Paused });
    await page.screenshot({ path: path.join(OUTPUT_DIR, "frame-15pct.png") });

    const f34 = await scrubToProgress(page, 0.30, 1);
    await page.waitForTimeout(200);
    report.transitionLog.push({ step: "34%", ...f34 });
    await page.screenshot({ path: path.join(OUTPUT_DIR, "frame-34pct.png") });

    // Cross 35% forward threshold -> Next.js Router navigates to /journey
    await page.mouse.wheel(0, 90);
    await page.waitForURL("**/journey", { timeout: 8000 });
    await page.locator("#journey-title").waitFor({ state: "attached", timeout: 8000 });
    const f36 = await readRT(page);
    assert.equal(f36.pathname, "/journey");
    assert.equal(f36.headerHeight, 0, "Desktop /journey header must take 0 height");
    assert.equal(f36.headerInert, true, "Desktop /journey header must be inert");
    assert.equal(f36.headerSame, true, "SiteHeader must remain mounted");
    assert.equal(f36.musicSame, true, "MusicPlayer must remain mounted");
    assert.deepEqual(f36.musicBox, homeMusicBox, "MusicPlayer position must remain identical across routes");
    report.transitionLog.push({ step: "36%", ...f36 });
    await page.screenshot({ path: path.join(OUTPUT_DIR, "frame-36pct.png") });

    const f65 = await scrubToProgress(page, 0.62, 1);
    await page.waitForTimeout(300);
    report.transitionLog.push({ step: "65%", ...f65 });
    await page.screenshot({ path: path.join(OUTPUT_DIR, "frame-65pct.png") });

    const f83 = await scrubToProgress(page, 0.80, 1);
    await page.waitForTimeout(250);
    report.transitionLog.push({ step: "83%", ...f83 });
    await page.screenshot({ path: path.join(OUTPUT_DIR, "frame-83pct.png") });

    // Complete 100%
    for (let i = 0; i < 10; i += 1) {
      await page.mouse.wheel(0, 100);
      await page.waitForTimeout(30);
    }
    await page.waitForTimeout(550);
    const f100 = await readRT(page);
    assert.equal(f100.pathname, "/journey");
    assert.equal(f100.mode, "idle");
    assert.equal(f100.clipPath, "");
    assert.equal(f100.headerHeight, 0);
    assert.equal(f100.headerSame, true);
    assert.equal(f100.musicSame, true);
    report.transitionLog.push({ step: "100%", ...f100 });
    await page.screenshot({ path: path.join(OUTPUT_DIR, "frame-100pct.png") });

    // Reverse from resting /journey top (scrollY === 0) -> mid -> back to /
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(450);
    for (let i = 0; i < 8; i += 1) {
      await page.mouse.wheel(0, -60);
      await page.waitForTimeout(35);
    }
    await page.waitForTimeout(300);
    const fRev = await readRT(page);
    assert.equal(fRev.mode, "active");
    assert.equal(fRev.direction, "reverse");
    report.transitionLog.push({ step: "reverse-mid", ...fRev });
    await page.screenshot({ path: path.join(OUTPUT_DIR, "frame-reverse-mid.png") });

    for (let i = 0; i < 12; i += 1) {
      await page.mouse.wheel(0, -100);
      await page.waitForTimeout(30);
    }
    await page.waitForURL(`${BASE_URL}/`, { timeout: 8000 });
    await page.waitForTimeout(550);
    const fBack = await readRT(page);
    assert.equal(fBack.pathname, "/");
    assert.equal(fBack.mode, "idle");
    assert.equal(fBack.spaAlive, true);
    assert.equal(fBack.headerSame, true);
    assert.equal(fBack.musicSame, true);
    report.transitionLog.push({ step: "reverse-done", ...fBack });

    // Dynamics cross-route ?event= jump
    const firstDynamic = page.locator(".home-dynamics-item").first();
    const targetEventId = await firstDynamic.getAttribute("data-dynamic-event-id");
    await firstDynamic.click();
    await page.waitForURL(`**/journey?event=${targetEventId}`, { timeout: 8000 });
    await page.locator(`[data-timeline-card="${targetEventId}"][data-timeline-highlighted="true"]`).waitFor({
      state: "visible",
      timeout: 5000,
    });
    report.checks.dynamicsCrossRoute = targetEventId;
    await ctx.close();
  }

  // 3. Direct access /journey desktop + refresh + keyboard back link
  {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 810 } });
    const page = await ctx.newPage();
    page.on("pageerror", (e) => report.errors.push(`direct-journey: ${e.message}`));
    await mockApis(page, { loggedIn: true, hasHonors: true });
    await page.goto(`${BASE_URL}/journey`, { waitUntil: "domcontentloaded" });
    await page.locator(".journey-back-link").waitFor({ state: "visible", timeout: 10000 });
    await page.waitForTimeout(350);
    const dj = await readRT(page);
    assert.equal(dj.headerHeight, 0, "Direct /journey desktop must hide header");
    assert.equal(dj.headerInert, true, "Direct /journey desktop header must be inert");
    await page.screenshot({ path: path.join(OUTPUT_DIR, "v2-journey-desktop-direct.png") });
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.locator(".journey-back-link").waitFor({ state: "visible", timeout: 10000 });
    await page.locator(".journey-back-link").focus();
    await page.keyboard.press("Enter");
    await page.waitForURL(`${BASE_URL}/`, { timeout: 8000 });
    report.checks.directJourneyAndKeyboardBack = true;
    await ctx.close();
  }

  // 4. Desktop regression viewports (1920x1080, 1280x720, 1024x768)
  for (const [w, h] of [[1920, 1080], [1280, 720], [1024, 768]]) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h } });
    const page = await ctx.newPage();
    page.on("pageerror", (e) => report.errors.push(`vp-${w}x${h}: ${e.message}`));
    await mockApis(page, { loggedIn: true, hasHonors: true });
    await page.addInitScript(() => {
      window.sessionStorage.setItem("niuren-home-login-prompt-dismissed", "1");
    });
    await page.goto(`${BASE_URL}/`, { waitUntil: "domcontentloaded" });
    await page.locator(".home-welcome-name").waitFor({ state: "visible", timeout: 10000 });
    await page.waitForTimeout(300);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
    assert.equal(overflow, false, `${w}x${h} horizontal overflow`);
    await page.screenshot({ path: path.join(OUTPUT_DIR, `v2-${w}x${h}.png`) });
    report.viewports[`${w}x${h}`] = { overflow };
    await ctx.close();
  }

  // 5. Mobile regression viewports (430, 390, 360, 320)
  for (const w of [430, 390, 360, 320]) {
    const ctx = await browser.newContext({
      viewport: { width: w, height: 844 },
      isMobile: true,
      hasTouch: true,
    });
    const page = await ctx.newPage();
    page.on("pageerror", (e) => report.errors.push(`mobile-${w}: ${e.message}`));
    await mockApis(page, { loggedIn: true, hasHonors: true });
    await page.addInitScript(() => {
      window.sessionStorage.setItem("niuren-home-login-prompt-dismissed", "1");
    });
    await page.goto(`${BASE_URL}/`, { waitUntil: "domcontentloaded" });
    await page.locator(".home-welcome-name").waitFor({ state: "visible", timeout: 10000 });
    await page.waitForTimeout(300);
    const homeOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
    assert.equal(homeOverflow, false, `Mobile ${w} / overflow`);
    if (w === 390 || w === 320) {
      await page.screenshot({ path: path.join(OUTPUT_DIR, `v2-mobile-${w}.png`) });
    }
    await page.goto(`${BASE_URL}/journey`, { waitUntil: "domcontentloaded" });
    await page.locator(".journey-back-link").waitFor({ state: "visible", timeout: 10000 });
    const journeyOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
    const mobileHeaderVisible = await page.evaluate(
      () => document.querySelector(".site-header")?.getBoundingClientRect().height > 20,
    );
    assert.equal(journeyOverflow, false, `Mobile ${w} /journey overflow`);
    assert.equal(mobileHeaderVisible, true, `Mobile ${w} /journey must keep normal header`);
    if (w === 390) {
      await page.screenshot({ path: path.join(OUTPUT_DIR, "v2-journey-mobile.png") });
    }
    report.viewports[`mobile-${w}`] = { homeOverflow, journeyOverflow, mobileHeaderVisible };
    await ctx.close();
  }

  assert.equal(report.errors.length, 0, `Page errors: ${report.errors.join("; ")}`);
  await fs.writeFile(path.join(OUTPUT_DIR, "v2-metrics.json"), JSON.stringify(report, null, 2));
  console.log(
    JSON.stringify({
      ok: true,
      scrollHeights1440: {
        guest: report.metrics1440.guest.scrollHeight,
        loggedInHonors: report.metrics1440["logged-in-honors"].scrollHeight,
        loggedInNoHonors: report.metrics1440["logged-in-no-honors"].scrollHeight,
      },
      meadowBottoms1440: {
        guest: report.metrics1440.guest.meadowFooter.bottom,
        loggedInHonors: report.metrics1440["logged-in-honors"].meadowFooter.bottom,
        loggedInNoHonors: report.metrics1440["logged-in-no-honors"].meadowFooter.bottom,
      },
      checks: report.checks,
      viewports: report.viewports,
    }),
  );
} finally {
  await browser.close();
}
