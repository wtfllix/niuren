import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright";

const BASE_URL = process.env.HOME_DASHBOARD_URL || "http://127.0.0.1:3100";
const OUTPUT_DIR = path.resolve("artifacts/home-dashboard");

const DESKTOP_VIEWPORTS = [
  { name: "1920x1080", width: 1920, height: 1080, expectSingleScreen: true },
  { name: "1440x810", width: 1440, height: 810, expectSingleScreen: true },
  { name: "1280x800", width: 1280, height: 800, expectSingleScreen: false },
  { name: "1024x768", width: 1024, height: 768, expectSingleScreen: false },
];
const TABLET_WIDTHS = [1023, 821];
const MOBILE_WIDTHS = [430, 390, 360, 320];

// At least 8 real owned honors + locked honor + edge cases (Beijing cross-day, null date, invalid date, square & fallback icon)
const MOCK_HONORS = {
  owned: [
    { id: "first_resident", unlockedAt: "2026-09-12T08:00:00.000Z", source: "signup" },
    { id: "checkin_7", unlockedAt: "2026-09-20T08:00:00.000Z", source: "checkin" },
    { id: "checkin_30", unlockedAt: "2026-10-15T08:00:00.000Z", source: "checkin" },
    { id: "checkin_100", unlockedAt: "2026-11-01T08:00:00.000Z", source: "checkin" },
    { id: "shanghai_pickem_gold", unlockedAt: "2026-11-10T08:00:00.000Z", source: "event" },
    { id: "event_mwund6pf", unlockedAt: "2026-11-20T16:30:00.000Z", source: "event" }, // UTC+8 cross-day -> 2026.11.21
    { id: "event_mwfa4i7k", unlockedAt: "2026-11-11T08:00:00.000Z", source: "event" },
    { id: "event_mwfazm03", unlockedAt: "2026-11-12T08:00:00.000Z", source: "event" },
    { id: "event_mwfbao6c", unlockedAt: "", source: "event" }, // Missing date edge case
    { id: "chat", unlockedAt: "invalid-date-value", source: "manual" }, // Invalid date + icon fallback edge case
  ],
  display: [
    "first_resident",
    "checkin_7",
    "checkin_30",
    "checkin_100",
    "shanghai_pickem_gold",
    "event_mwund6pf",
    "event_mwfa4i7k",
    "event_mwfazm03",
  ],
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
      id: "checkin_30",
      label: "牛棚熟客",
      english: "FAMILIAR FACE",
      type: "sticker",
      shape: "circle",
      imageUrl: "/images/account/honors/checkin_30-web-v1.webp",
      owned: true,
      unlockedAt: "2026-10-15T08:00:00.000Z",
      unlockDescription: "累计打卡 30 天",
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
      unlockedAt: "2026-11-01T08:00:00.000Z",
      unlockDescription: "累计打卡 100 天",
      secret: false,
      progress: null,
    },
    {
      id: "shanghai_pickem_gold",
      label: "上海冠军赛金币",
      english: "PICK'EMS GOLD",
      type: "medal",
      shape: "circle",
      imageUrl: "/images/account/honors/shanghai_pickem_gold-web-v1.webp",
      owned: true,
      unlockedAt: "2026-11-10T08:00:00.000Z",
      unlockDescription: "上海冠军赛竞猜最终得分达到 18 分",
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
      unlockedAt: "2026-11-20T16:30:00.000Z",
      unlockDescription: "长公主首秀 · 活动纪念",
      secret: false,
      progress: null,
    },
    {
      id: "event_mwfa4i7k",
      label: "旅牛 · 江西三日行 D1",
      english: "2026.11.11",
      type: "sticker",
      shape: "circle",
      imageUrl: "/images/account/honors/events/event_mwfa4i7k.webp",
      owned: true,
      unlockedAt: "2026-11-11T08:00:00.000Z",
      unlockDescription: "江西葛仙村 · 活动纪念",
      secret: false,
      progress: null,
    },
    {
      id: "event_mwfazm03",
      label: "旅牛 · 江西三日行 D2",
      english: "2026.11.12",
      type: "sticker",
      shape: "circle",
      imageUrl: "/images/account/honors/events/event_mwfazm03.webp",
      owned: true,
      unlockedAt: "2026-11-12T08:00:00.000Z",
      unlockDescription: "江西三清山 · 活动纪念",
      secret: false,
      progress: null,
    },
    {
      id: "event_mwfbao6c",
      label: "旅牛 · 江西三日行 D3",
      english: "2026.11.13",
      type: "sticker",
      shape: "circle",
      imageUrl: "/images/account/honors/events/event_mwfbao6c.webp",
      owned: true,
      unlockedAt: null,
      unlockDescription: "江西婺女洲 · 活动纪念",
      secret: false,
      progress: null,
    },
    {
      id: "chat",
      label: "热心交流",
      english: "CHAT",
      type: "medal",
      shape: "circle",
      owned: true,
      unlockedAt: "invalid-date-value",
      unlockDescription: "暂未开放获取",
      secret: false,
      progress: null,
    },
    {
      id: "checkin_365",
      label: "一年同行",
      english: "ONE YEAR TOGETHER",
      type: "sticker",
      shape: "circle",
      imageUrl: "/images/account/honors/checkin_365-web-v1.webp",
      owned: false,
      unlockedAt: null,
      unlockDescription: "累计打卡 365 天",
      secret: false,
      progress: { current: 100, target: 365, unit: "天" },
    },
  ],
};

function rectsOverlap(a, b) {
  if (!a || !b) return false;
  return !(a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom);
}

async function setupRoutes(
  page,
  {
    loggedIn = true,
    communityEnabled = true,
    savedDisplayRef = { current: [...MOCK_HONORS.display] },
    noHonors = false,
    failHonorSaveRef = { current: false },
    accountGetCounterRef = { current: 0 },
    accountStateOverrideRef = null,
    weeklyPickHandler = null,
  },
) {
  await page.route("**/api/v1/visitors", (route) =>
    route.fulfill({ json: { enabled: true, count: 1688 } }),
  );
  await page.route("**/api/account/check-in", (route) =>
    route.fulfill({
      json: {
        ok: true,
        checkin: { checkedInToday: true, totalDays: 14, lastCheckinDate: "2026-12-07" },
      },
    }),
  );
  await page.route("**/api/community/status", (route) =>
    route.fulfill({ json: { enabled: communityEnabled } }),
  );
  await page.route("**/api/announcements/current", (route) =>
    route.fulfill({ json: { announcement: null } }),
  );
  await page.route("**/api/v1/comments", (route) =>
    route.fulfill({ json: { enabled: true, comments: [] } }),
  );
  if (weeklyPickHandler) {
    await page.route("**/api/v1/weekly-pick", weeklyPickHandler);
  }
  await page.route("**/api/account**", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.pathname !== "/api/account") {
      await route.continue();
      return;
    }
    if (url.searchParams.has("section")) {
      await route.fulfill({ json: { items: [], hasMore: false } });
      return;
    }
    if (req.method() === "POST") {
      const body = JSON.parse(req.postData() || "{}");
      if (body.action === "update-honor-display" && Array.isArray(body.honorIds)) {
        if (failHonorSaveRef.current) {
          await route.fulfill({ status: 500, json: { error: "模拟保存失败，请稍后重试。" } });
          return;
        }
        savedDisplayRef.current = body.honorIds;
        await route.fulfill({ json: { ok: true, honorIds: body.honorIds } });
        return;
      }
      await route.fulfill({ status: 400, json: { error: "Unsupported mock action" } });
      return;
    }

    accountGetCounterRef.current += 1;
    const isLoggedIn = accountStateOverrideRef ? accountStateOverrideRef.current : loggedIn;
    if (!isLoggedIn) {
      await route.fulfill({ json: { enabled: true, user: null } });
      return;
    }

    await route.fulfill({
      json: {
        enabled: true,
        user: {
          id: "u_home_dashboard_test",
          name: "三千小牛测试",
          email: "test@niu123.net",
          publicNumber: 2600888,
          joinedAt: "2026-09-12T08:00:00.000Z",
          avatarUrl: null,
          niuAddress: "三千牛棚",
        },
        honors: noHonors
          ? {
              owned: [],
              display: [],
              collection: MOCK_HONORS.collection.map((h) => ({
                ...h,
                owned: false,
                unlockedAt: null,
              })),
            }
          : { ...MOCK_HONORS, display: savedDisplayRef.current },
        residentStatus: {
          selectedId: "resident",
          unlocked: [{ id: "resident", label: "正式居民" }],
        },
      },
    });
  });
}

async function inspectHonorBoard(page) {
  return page.evaluate(async () => {
    const section = document.querySelector(".home-dash-honors");
    const board = document.querySelector(".home-honors-board");
    const frame = document.querySelector(".home-honors-board-frame");
    const head = document.querySelector(".home-honors-head");
    const slots = Array.from(document.querySelectorAll(".home-honor-slot"));
    const boardRect = board?.getBoundingClientRect();
    const frameRect = frame?.getBoundingClientRect();
    const headRect = head?.getBoundingClientRect();
    const sectionStyle = section ? getComputedStyle(section) : null;
    const frameStyle = frame ? getComputedStyle(frame) : null;
    const isNativeCompact = frameStyle ? frameStyle.display === "none" : false;
    const hasNineSliceFrame = Boolean(
      frameStyle
      && frameStyle.borderImageSource.includes("honor-sticker-board.webp")
      && frameStyle.borderImageSlice.includes("fill"),
    );
    const assetResponse = await fetch("/images/home/honor-sticker-board.webp");
    const bgLoaded = assetResponse.ok;
    const slotData = slots.map((slot) => {
      const sticker = slot.querySelector(".home-honor-sticker");
      const date = slot.querySelector(".home-honor-slot-date");
      const sRect = sticker?.getBoundingClientRect() ?? null;
      const dRect = date?.getBoundingClientRect() ?? null;
      return {
        index: Number(slot.getAttribute("data-slot-index")),
        honorId: slot.getAttribute("data-honor-id"),
        filled: slot.classList.contains("is-filled"),
        empty: slot.classList.contains("is-empty"),
        sample: slot.classList.contains("is-sample"),
        ariaLabel: slot.getAttribute("aria-label"),
        dateText: date?.textContent?.trim() ?? null,
        stickerRect: sRect
          ? { left: sRect.left, right: sRect.right, top: sRect.top, bottom: sRect.bottom, width: sRect.width, height: sRect.height }
          : null,
        dateRect: dRect
          ? { left: dRect.left, right: dRect.right, top: dRect.top, bottom: dRect.bottom, width: dRect.width, height: dRect.height }
          : null,
      };
    });
    return {
      mode: board?.getAttribute("data-honors-mode") ?? null,
      isNativeCompact,
      hasNineSliceFrame,
      outerCardStripped: Boolean(
        sectionStyle
        && sectionStyle.backgroundColor === "rgba(0, 0, 0, 0)"
        && sectionStyle.borderTopWidth === "0px"
        && sectionStyle.boxShadow === "none"
        && sectionStyle.paddingTop === "0px",
      ),
      bgLoaded,
      boardRect: boardRect
        ? { left: boardRect.left, right: boardRect.right, top: boardRect.top, bottom: boardRect.bottom, width: boardRect.width, height: boardRect.height }
        : null,
      frameRect: frameRect
        ? { left: frameRect.left, right: frameRect.right, top: frameRect.top, bottom: frameRect.bottom, width: frameRect.width, height: frameRect.height }
        : null,
      headRect: headRect
        ? { left: headRect.left, right: headRect.right, top: headRect.top, bottom: headRect.bottom, width: headRect.width, height: headRect.height }
        : null,
      totalSlots: slots.length,
      filledCount: slotData.filter((s) => s.filled).length,
      emptyCount: slotData.filter((s) => s.empty).length,
      slots: slotData,
    };
  });
}

function assertBoardGeometry(boardInfo, label, { expectNativeCompact = false } = {}) {
  assert.equal(boardInfo.outerCardStripped, true, `${label}: outer .home-dash-honors must not have cream card background/border/shadow/padding`);
  assert.equal(boardInfo.isNativeCompact, expectNativeCompact, `${label}: expected nativeCompact=${expectNativeCompact}, got ${boardInfo.isNativeCompact}`);
  if (!expectNativeCompact) {
    assert.equal(boardInfo.bgLoaded, true, `${label}: stickerboard WebP asset failed to load`);
    assert.equal(boardInfo.hasNineSliceFrame, true, `${label}: expected nine-slice border-image frame`);
  }
  assert.equal(boardInfo.totalSlots, 8, `${label}: expected exactly 8 slots, got ${boardInfo.totalSlots}`);
  assert.equal(
    boardInfo.filledCount + boardInfo.emptyCount,
    8,
    `${label}: filled(${boardInfo.filledCount}) + empty(${boardInfo.emptyCount}) must equal 8`,
  );
  const b = boardInfo.boardRect;
  const h = boardInfo.headRect;
  assert(b && b.width > 0 && b.height > 0, `${label}: board has zero dimensions`);
  assert(h && h.left >= b.left && h.right <= b.right + 1 && h.top >= b.top && h.bottom <= b.bottom, `${label}: header must sit inside board`);

  const filledDates = boardInfo.slots.filter((s) => s.dateRect);
  for (let i = 0; i < filledDates.length; i += 1) {
    const cur = filledDates[i];
    if (!expectNativeCompact) {
      assert(
        cur.dateRect.left >= b.left + b.width * 0.04 && cur.dateRect.right <= b.right - b.width * 0.04,
        `${label}: slot ${cur.index} date overflows board horizontal bounds`,
      );
      assert(
        cur.dateRect.bottom <= b.bottom - b.height * 0.04,
        `${label}: slot ${cur.index} date overflows board bottom frame`,
      );
    } else {
      assert(
        cur.dateRect.left >= b.left && cur.dateRect.right <= b.right + 1,
        `${label}: native compact slot ${cur.index} date overflows card bounds`,
      );
    }
    for (let j = i + 1; j < filledDates.length; j += 1) {
      const other = filledDates[j];
      assert.equal(
        rectsOverlap(cur.dateRect, other.dateRect),
        false,
        `${label}: date overlap between slot ${cur.index} and slot ${other.index}`,
      );
    }
  }
}

async function collectTabModuleOrder(page) {
  const seen = [];
  await page.locator("#home-title").evaluate((el) => {
    el.setAttribute("tabindex", "-1");
    el.focus();
  });
  for (let step = 0; step < 30; step += 1) {
    await page.keyboard.press("Tab");
    const mod = await page.evaluate(() => {
      const active = document.activeElement;
      if (!active) return null;
      const selectors = [
        ["welcome", ".home-dash-welcome"],
        ["carousel", ".home-dash-carousel"],
        ["quick", ".home-dash-quick"],
        ["timeMachine", ".home-dash-time-machine"],
        ["cinema", ".home-dash-cinema"],
        ["dynamics", ".home-dash-dynamics"],
        ["honors", ".home-dash-honors"],
        ["weekly", ".home-dash-weekly"],
        ["meadow", ".home-meadow-footer"],
      ];
      for (const [name, sel] of selectors) {
        if (active.closest(sel)) return name;
      }
      return null;
    });
    if (mod && seen.at(-1) !== mod && !seen.includes(mod)) {
      seen.push(mod);
    }
    if (mod === "meadow") break;
  }
  await page.locator("#home-title").evaluate((el) => el.removeAttribute("tabindex"));
  return seen;
}

await fs.mkdir(OUTPUT_DIR, { recursive: true });
const browser = await chromium.launch({ headless: true });
const report = {
  desktop: {},
  tablet: {},
  mobile: {},
  honorsV2: {},
  scrollTraveler: {},
  interactions: {},
  accountGetCountOnInit: 0,
  errors: [],
};

try {
  // 1. Desktop matrix (1920x1080, 1440x810, 1280x800, 1024x768) with full 8 honors
  for (const vp of DESKTOP_VIEWPORTS) {
    const { name, width, height, expectSingleScreen } = vp;
    const context = await browser.newContext({ viewport: { width, height } });
    const page = await context.newPage();
    page.on("pageerror", (err) => report.errors.push(`desktop-${name}: ${err.message}`));
    const accountGetCounterRef = { current: 0 };
    await setupRoutes(page, { loggedIn: true, communityEnabled: true, accountGetCounterRef });
    await page.addInitScript(() => {
      window.sessionStorage.setItem("niuren-home-login-prompt-dismissed", "1");
    });

    await page.goto(`${BASE_URL}/`, { waitUntil: "domcontentloaded" });
    await page.locator(".home-welcome-name").waitFor({ state: "visible", timeout: 10000 });
    await page.locator('.home-honors-board[data-honors-mode="logged-in"]').waitFor({ state: "visible", timeout: 10000 });
    await page.waitForTimeout(450);

    if (name === "1440x810") {
      report.accountGetCountOnInit = accountGetCounterRef.current;
      assert.equal(
        accountGetCounterRef.current,
        1,
        `Expected 1 deduplicated GET /api/account on home init, got ${accountGetCounterRef.current}`,
      );
    }

    const boardInfo = await inspectHonorBoard(page);
    assertBoardGeometry(boardInfo, `desktop-${name}`, { expectNativeCompact: name === "1024x768" });
    assert.equal(boardInfo.filledCount, 8, `desktop-${name}: expected 8 filled honors`);
    assert.equal(boardInfo.emptyCount, 0, `desktop-${name}: expected 0 empty slots`);
    // Verify Beijing cross-day date for event_mwund6pf (slot 5)
    assert.equal(boardInfo.slots[5].dateText, "2026.11.21", "Beijing cross-day unlockedAt must format as 2026.11.21");
    if (name === "1024x768") {
      await page.locator(".home-dash-honors").screenshot({ path: path.join(OUTPUT_DIR, "honors-v2-native-compact-1024.png") });
    }

    const metrics = await page.evaluate(() => {
      const box = (sel) => {
        const el = document.querySelector(sel);
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return {
          left: Math.round(r.left * 10) / 10,
          right: Math.round(r.right * 10) / 10,
          top: Math.round(r.top * 10) / 10,
          bottom: Math.round(r.bottom * 10) / 10,
          width: Math.round(r.width * 10) / 10,
          height: Math.round(r.height * 10) / 10,
        };
      };
      const gridChildren = Array.from(document.querySelectorAll(".home-dashboard-grid > *")).map((el) => ({
        cls: el.className,
        order: getComputedStyle(el).order,
      }));
      const quickTile = box(".home-quick-tile");
      return {
        overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
        scrollHeight: document.documentElement.scrollHeight,
        viewportHeight: window.innerHeight,
        welcome: box(".home-dash-welcome"),
        timeMachine: box(".home-dash-time-machine"),
        cinema: box(".home-dash-cinema"),
        quick: box(".home-dash-quick"),
        quickTile,
        quickTileRatio: quickTile ? Number((quickTile.width / quickTile.height).toFixed(2)) : null,
        carousel: box(".home-dash-carousel"),
        carouselStage: box(".moment-replay-stage"),
        dynamics: box(".home-dash-dynamics"),
        honors: box(".home-dash-honors"),
        honorsVisible: (() => {
          const frame = document.querySelector(".home-honors-board-frame");
          const isNative = frame ? getComputedStyle(frame).display === "none" : false;
          return box(isNative ? ".home-honors-board" : ".home-honors-board-frame");
        })(),
        weekly: box(".home-dash-weekly"),
        musicPlayer: box(".music-player"),
        meadow: box(".home-meadow-footer"),
        journeyEntryLink: box(".home-journey-entry-link"),
        dynamicCount: document.querySelectorAll(".home-dynamics-item").length,
        gridChildren,
      };
    });

    assert.equal(metrics.overflow, false, `Desktop ${name} has horizontal overflow`);
    assert.equal(metrics.dynamicCount, 3, "Dynamics card must show 3 events");
    assert(
      Math.abs(metrics.dynamics.left - metrics.quick.left) <= 1.5,
      `Desktop ${name}: dynamics.left (${metrics.dynamics.left}) != quick.left (${metrics.quick.left})`,
    );
    assert(
      Math.abs(metrics.weekly.right - metrics.carousel.right) <= 1.5,
      `Desktop ${name}: weekly.right (${metrics.weekly.right}) != carousel.right (${metrics.carousel.right})`,
    );
    assert(
      metrics.welcome.left < metrics.quick.left,
      `Desktop ${name}: welcome must be to the left of quick links`,
    );
    assert(
      Math.abs(metrics.dynamics.height - metrics.honors.height) <= 1.5
        && Math.abs(metrics.honors.height - metrics.weekly.height) <= 1.5,
      `Desktop ${name}: bottom row card heights not unified (${metrics.dynamics.height}, ${metrics.honors.height}, ${metrics.weekly.height})`,
    );
    // Visible wooden frame top/bottom must also align with dynamics & weekly pick cards (not just outer grid cell)
    const visibleHonorsBox = metrics.honorsVisible;
    assert(
      visibleHonorsBox
        && Math.abs(visibleHonorsBox.top - metrics.dynamics.top) <= 2
        && Math.abs(visibleHonorsBox.bottom - metrics.dynamics.bottom) <= 2
        && Math.abs(visibleHonorsBox.top - metrics.weekly.top) <= 2
        && Math.abs(visibleHonorsBox.bottom - metrics.weekly.bottom) <= 2,
      `Desktop ${name}: visible honors board bounds (${visibleHonorsBox?.top}..${visibleHonorsBox?.bottom}) not aligned with dynamics (${metrics.dynamics.top}..${metrics.dynamics.bottom}) and weekly (${metrics.weekly.top}..${metrics.weekly.bottom})`,
    );
    assert.equal(rectsOverlap(metrics.quick, metrics.dynamics), false, `Desktop ${name}: quick overlaps dynamics`);
    assert.equal(rectsOverlap(metrics.carousel, metrics.weekly), false, `Desktop ${name}: carousel overlaps weekly`);
    if (expectSingleScreen) {
      assert(
        metrics.scrollHeight <= height + 2,
        `Desktop ${name}: expected single-screen fit <= ${height + 2}px, got ${metrics.scrollHeight}px`,
      );
      assert(
        metrics.journeyEntryLink && metrics.journeyEntryLink.bottom <= height + 1,
        `Desktop ${name}: journey entry link not fully visible in first screen (bottom=${metrics.journeyEntryLink?.bottom})`,
      );
      assert.equal(rectsOverlap(metrics.musicPlayer, metrics.weekly), false, `Desktop ${name}: music player overlaps weekly`);
      assert.equal(rectsOverlap(metrics.musicPlayer, metrics.honors), false, `Desktop ${name}: music player overlaps honors`);
      assert.equal(rectsOverlap(metrics.musicPlayer, metrics.dynamics), false, `Desktop ${name}: music player overlaps dynamics`);
    }
    assert(
      metrics.gridChildren.every((c) => c.order === "0"),
      `Desktop ${name} must not use CSS order`,
    );

    await page.screenshot({ path: path.join(OUTPUT_DIR, `desktop-${name}.png`), fullPage: false });

    if (name === "1440x810") {
      await page.screenshot({ path: path.join(OUTPUT_DIR, "desktop-1440x810-full.png"), fullPage: true });
      await page.locator(".home-dash-honors").screenshot({ path: path.join(OUTPUT_DIR, "honors-v2-closeup-8.png") });
      await page.locator(".home-honors-board").screenshot({ path: path.join(OUTPUT_DIR, "honors-v2-full-8.png") });

      // Desktop Tab order sanity
      const desktopTabOrder = await collectTabModuleOrder(page);
      report.interactions.desktopTabOrder = desktopTabOrder;
      assert.deepEqual(
        desktopTabOrder.slice(0, 8),
        ["welcome", "carousel", "quick", "timeMachine", "cinema", "dynamics", "honors", "weekly"],
        `Unexpected desktop Tab order: ${desktopTabOrder.join(" -> ")}`,
      );

      // Verify carousel next slide & edge-to-edge 16:9 adaptive video stage
      await page.locator('.moment-replay-controls button[aria-label="查看下一项"]').click();
      await page.waitForTimeout(400);
      const videoSlide = await page.evaluate(() => {
        const stage = document.querySelector(".moment-replay-stage")?.getBoundingClientRect();
        const story = document.querySelector(".moment-replay-story")?.getBoundingClientRect();
        return {
          hasBackdrop: Boolean(document.querySelector(".moment-replay-backdrop")),
          videoFit: document.querySelector(".moment-replay-image.is-video")
            ? getComputedStyle(document.querySelector(".moment-replay-image.is-video")).objectFit
            : null,
          stageRatio: stage && stage.height > 0 ? Number((stage.width / stage.height).toFixed(3)) : null,
          storyWidth: story ? Math.round(story.width) : null,
          hasWatchLink: Boolean(document.querySelector(".moment-watch-button")),
        };
      });
      assert.equal(videoSlide.hasBackdrop, false, "Video slide should not render blurred backdrop");
      assert.equal(videoSlide.videoFit, "cover", "Video slide should fill stage with object-fit: cover");
      assert(videoSlide.stageRatio !== null && videoSlide.stageRatio <= 1.80, `Video stage ratio ${videoSlide.stageRatio} > 1.80`);
      assert(videoSlide.storyWidth !== null && videoSlide.storyWidth >= 210, `Story width ${videoSlide.storyWidth} < 210`);
      assert.equal(videoSlide.hasWatchLink, true, "Video slide missing watch link");
      report.interactions.carouselVideoSlide = videoSlide;
    }

    report.desktop[name] = { ...metrics, boardWidth: Math.round(boardInfo.boardRect.width) };
    await context.close();
  }

  // 2. Tablet narrow-column check (1023px, 821px)
  for (const width of TABLET_WIDTHS) {
    const context = await browser.newContext({ viewport: { width, height: 900 } });
    const page = await context.newPage();
    page.on("pageerror", (err) => report.errors.push(`tablet-${width}: ${err.message}`));
    await setupRoutes(page, { loggedIn: true, communityEnabled: true });
    await page.addInitScript(() => {
      window.sessionStorage.setItem("niuren-home-login-prompt-dismissed", "1");
    });
    await page.goto(`${BASE_URL}/`, { waitUntil: "domcontentloaded" });
    await page.locator('.home-honors-board[data-honors-mode="logged-in"]').waitFor({ state: "visible", timeout: 10000 });
    await page.waitForTimeout(350);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
    assert.equal(overflow, false, `Tablet ${width}px has horizontal overflow`);
    const boardInfo = await inspectHonorBoard(page);
    assertBoardGeometry(boardInfo, `tablet-${width}`, { expectNativeCompact: width === 821 });
    await page.locator(".home-dash-honors").screenshot({
      path: path.join(OUTPUT_DIR, width === 821 ? "honors-v2-native-compact-821.png" : `honors-v2-tablet-${width}.png`),
    });
    report.tablet[width] = {
      overflow,
      nativeCompact: boardInfo.isNativeCompact,
      boardWidth: Math.round(boardInfo.boardRect.width),
      filledCount: boardInfo.filledCount,
    };
    await context.close();
  }

  // 3. Mobile matrix (430, 390, 360, 320)
  for (const width of MOBILE_WIDTHS) {
    const context = await browser.newContext({
      viewport: { width, height: 844 },
      isMobile: true,
      hasTouch: true,
    });
    const page = await context.newPage();
    page.on("pageerror", (err) => report.errors.push(`mobile-${width}: ${err.message}`));
    await setupRoutes(page, { loggedIn: true, communityEnabled: true });
    await page.addInitScript(() => {
      window.sessionStorage.setItem("niuren-home-login-prompt-dismissed", "1");
    });

    await page.goto(`${BASE_URL}/`, { waitUntil: "domcontentloaded" });
    await page.locator(".home-welcome-name").waitFor({ state: "visible", timeout: 10000 });
    await page.locator('.home-honors-board[data-honors-mode="logged-in"]').waitFor({ state: "visible", timeout: 10000 });
    await page.waitForTimeout(350);

    const boardInfo = await inspectHonorBoard(page);
    assertBoardGeometry(boardInfo, `mobile-${width}`);

    const mobileMetrics = await page.evaluate(() => {
      const topOf = (sel) => {
        const el = document.querySelector(sel);
        return el ? Math.round(el.getBoundingClientRect().top + window.scrollY) : null;
      };
      const editBtn = document.querySelector(".home-dash-ghost-btn")?.getBoundingClientRect();
      return {
        overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
        editBtnHeight: editBtn ? Math.round(editBtn.height) : null,
        tops: {
          welcome: topOf(".home-dash-welcome"),
          carousel: topOf(".home-dash-carousel"),
          quick: topOf(".home-dash-quick"),
          timeMachine: topOf(".home-dash-time-machine"),
          cinema: topOf(".home-dash-cinema"),
          dynamics: topOf(".home-dash-dynamics"),
          honors: topOf(".home-dash-honors"),
          weekly: topOf(".home-dash-weekly"),
          meadow: topOf(".home-meadow-footer"),
        },
      };
    });

    assert.equal(mobileMetrics.overflow, false, `Mobile ${width}px has horizontal overflow`);
    assert(
      mobileMetrics.editBtnHeight !== null && mobileMetrics.editBtnHeight >= 44,
      `Mobile ${width}px edit button touch target too small: ${mobileMetrics.editBtnHeight}px`,
    );
    const orderedKeys = [
      "welcome",
      "carousel",
      "quick",
      "timeMachine",
      "cinema",
      "dynamics",
      "honors",
      "weekly",
      "meadow",
    ];
    for (let i = 1; i < orderedKeys.length; i += 1) {
      const prev = mobileMetrics.tops[orderedKeys[i - 1]];
      const curr = mobileMetrics.tops[orderedKeys[i]];
      assert(
        prev !== null && curr !== null && prev < curr,
        `Mobile ${width}px order violation: ${orderedKeys[i - 1]}(${prev}) must be above ${orderedKeys[i]}(${curr})`,
      );
    }

    await page.screenshot({ path: path.join(OUTPUT_DIR, `mobile-${width}.png`), fullPage: false });
    if (width === 390 || width === 320) {
      await page.locator(".home-dash-honors").scrollIntoViewIfNeeded();
      await page.waitForTimeout(150);
      await page.locator(".home-dash-honors").screenshot({ path: path.join(OUTPUT_DIR, `honors-v2-mobile-${width}.png`) });
    }

    if (width === 390) {
      await page.evaluate(() => window.scrollTo(0, 0));
      const mobileTabOrder = await collectTabModuleOrder(page);
      report.interactions.mobileTabOrder = mobileTabOrder;
      assert.deepEqual(
        mobileTabOrder.slice(0, 8),
        ["welcome", "carousel", "quick", "timeMachine", "cinema", "dynamics", "honors", "weekly"],
        `Mobile 390px Tab order mismatch: ${mobileTabOrder.join(" -> ")}`,
      );
    }

    report.mobile[width] = { ...mobileMetrics, boardWidth: Math.round(boardInfo.boardRect.width) };
    await context.close();
  }

  // 4. Honors V2 count & edge-case matrix: 0, 1, 3, 5, 8 + invalid/unowned/duplicate + missing/invalid dates
  {
    const cases = [
      {
        name: "empty-0",
        display: [],
        expectIds: [],
        screenshot: "honors-v2-empty-0.png",
      },
      {
        name: "single-1",
        display: ["first_resident"],
        expectIds: ["first_resident"],
        screenshot: "honors-v2-single-1.png",
      },
      {
        name: "three-with-invalid-and-duplicate",
        display: ["event_mwund6pf", "checkin_365", "non_existent_id", "event_mwfbao6c", "event_mwund6pf", "chat"],
        expectIds: ["event_mwund6pf", "event_mwfbao6c", "chat"],
        screenshot: null,
      },
      {
        name: "five-ordered",
        display: ["event_mwfazm03", "shanghai_pickem_gold", "first_resident", "checkin_100", "checkin_7"],
        expectIds: ["event_mwfazm03", "shanghai_pickem_gold", "first_resident", "checkin_100", "checkin_7"],
        screenshot: null,
      },
    ];

    for (const c of cases) {
      const ctx = await browser.newContext({ viewport: { width: 1440, height: 810 } });
      const page = await ctx.newPage();
      page.on("pageerror", (err) => report.errors.push(`honors-case-${c.name}: ${err.message}`));
      await setupRoutes(page, { loggedIn: true, savedDisplayRef: { current: [...c.display] } });
      await page.addInitScript(() => {
        window.sessionStorage.setItem("niuren-home-login-prompt-dismissed", "1");
      });
      await page.goto(`${BASE_URL}/`, { waitUntil: "domcontentloaded" });
      await page.locator('.home-honors-board[data-honors-mode="logged-in"]').waitFor({ state: "visible", timeout: 10000 });
      await page.waitForTimeout(250);

      const boardInfo = await inspectHonorBoard(page);
      assertBoardGeometry(boardInfo, `honors-case-${c.name}`);
      assert.equal(boardInfo.filledCount, c.expectIds.length, `${c.name}: filled count mismatch`);
      assert.equal(boardInfo.emptyCount, 8 - c.expectIds.length, `${c.name}: empty count mismatch`);
      assert.deepEqual(
        boardInfo.slots.slice(0, c.expectIds.length).map((s) => s.honorId),
        c.expectIds,
        `${c.name}: honor order/filtering mismatch`,
      );
      if (c.name === "three-with-invalid-and-duplicate") {
        assert.equal(boardInfo.slots[0].dateText, "2026.11.21", "Cross-day date mismatch");
        assert.equal(boardInfo.slots[1].dateText, null, "Missing unlockedAt must not render date");
        assert.equal(boardInfo.slots[2].dateText, null, "Invalid unlockedAt must not render date");
      }
      if (c.screenshot) {
        await page.locator(".home-dash-honors").screenshot({ path: path.join(OUTPUT_DIR, c.screenshot) });
      }
      report.honorsV2[c.name] = { filled: boardInfo.filledCount, empty: boardInfo.emptyCount };
      await ctx.close();
    }
  }

  // 5. Guest + Xiaoniushu unavailable + No honors state
  {
    const guestCtx = await browser.newContext({ viewport: { width: 1440, height: 810 } });
    const guestPage = await guestCtx.newPage();
    guestPage.on("pageerror", (err) => report.errors.push(`guest: ${err.message}`));
    await setupRoutes(guestPage, { loggedIn: false, communityEnabled: false });
    await guestPage.addInitScript(() => {
      window.sessionStorage.setItem("niuren-home-login-prompt-dismissed", "1");
    });

    await guestPage.goto(`${BASE_URL}/`, { waitUntil: "domcontentloaded" });
    await guestPage.locator(".home-welcome-login-btn").waitFor({ state: "visible", timeout: 10000 });
    await guestPage.locator('.home-honors-board[data-honors-mode="guest"]').waitFor({ state: "visible", timeout: 10000 });
    assert.equal(await guestPage.locator(".home-welcome-niuid").count(), 0, "Guest must not show fake NIUID");
    assert.equal(await guestPage.locator(".home-honors-sample-tag").count(), 1, "Guest must show sample tag");

    const guestBoard = await inspectHonorBoard(guestPage);
    assertBoardGeometry(guestBoard, "guest");
    assert.equal(guestBoard.filledCount, 3, "Guest must show 3 sample honors");
    assert.equal(guestBoard.emptyCount, 5, "Guest must show 5 empty slots");
    assert.equal(
      guestBoard.slots.every((s) => s.dateText === null),
      true,
      "Guest sample honors must not render private dates",
    );

    const xnsTile = guestPage.locator('[data-quick-entry="xiaoniushu"]');
    assert.equal(await xnsTile.evaluate((el) => el.tagName), "DIV", "Disabled Xiaoniushu must not be an anchor");
    assert.equal(await xnsTile.getAttribute("aria-disabled"), null, "Static div must not misuse aria-disabled");
    assert.equal(await guestPage.locator('[data-quick-placeholder="slot-2"]').getAttribute("aria-disabled"), null);

    await guestPage.screenshot({ path: path.join(OUTPUT_DIR, "state-guest.png"), fullPage: false });
    await guestPage.locator(".home-dash-honors").screenshot({ path: path.join(OUTPUT_DIR, "honors-v2-guest.png") });
    report.interactions.guestAndDisabledQuickLink = true;
    await guestCtx.close();
  }

  // 6. Honor editor: pre-selected echo, cancel without change, save failure + retry, sync with /account (and draft isolation), bfcache sign-out, dynamics jump
  {
    const authCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const authPage = await authCtx.newPage();
    authPage.on("pageerror", (err) => report.errors.push(`auth: ${err.message}`));
    const savedDisplayRef = { current: ["first_resident", "checkin_7"] };
    const failHonorSaveRef = { current: true };
    const accountStateOverrideRef = { current: true };
    await setupRoutes(authPage, {
      loggedIn: true,
      communityEnabled: true,
      savedDisplayRef,
      failHonorSaveRef,
      accountStateOverrideRef,
    });
    await authPage.addInitScript(() => {
      window.sessionStorage.setItem("niuren-home-login-prompt-dismissed", "1");
    });

    await authPage.goto(`${BASE_URL}/`, { waitUntil: "domcontentloaded" });
    await authPage.locator('.home-honors-board[data-honors-mode="logged-in"]').waitFor({ state: "visible", timeout: 10000 });

    // Open Honor dialog -> verify pre-selected echo & cancel does not modify saved config
    await authPage.getByRole("button", { name: "编辑展示荣誉" }).click();
    const dialog = authPage.locator(".account-honor-dialog");
    await dialog.waitFor({ state: "visible", timeout: 5000 });
    assert.equal(await dialog.locator(".account-honor-selection li.is-filled").count(), 2, "Dialog must echo 2 pre-selected honors");
    await authPage.waitForTimeout(400);
    await authPage.screenshot({ path: path.join(OUTPUT_DIR, "state-honor-dialog.png"), fullPage: false });

    await authPage.locator(".account-honor-library-card", { hasText: "长公主首秀" }).click();
    assert.equal(await dialog.locator(".account-honor-selection li.is-filled").count(), 3);
    await dialog.getByRole("button", { name: "取消" }).click();
    await dialog.waitFor({ state: "hidden", timeout: 5000 });
    assert.deepEqual(savedDisplayRef.current, ["first_resident", "checkin_7"], "Cancel must not modify saved config");
    assert.equal((await inspectHonorBoard(authPage)).filledCount, 2, "Board must stay unchanged after cancel");

    // Reopen -> save failure shows error INSIDE dialog & preserves selection -> retry succeeds
    await authPage.getByRole("button", { name: "编辑展示荣誉" }).click();
    await dialog.waitFor({ state: "visible", timeout: 5000 });
    await authPage.locator(".account-honor-library-card", { hasText: "长公主首秀" }).click();
    await authPage.getByRole("button", { name: "应用到居住许可" }).click();
    const dialogError = dialog.locator(".account-honor-dialog-error");
    await dialogError.waitFor({ state: "visible", timeout: 5000 });
    assert.equal(await dialog.isVisible(), true, "Dialog should stay open on save failure");
    assert.equal(
      await dialog.locator(".account-honor-selection li.is-filled").count(),
      3,
      "User's edited selection must be preserved on save failure",
    );

    failHonorSaveRef.current = false;
    await authPage.getByRole("button", { name: "应用到居住许可" }).click();
    await dialog.waitFor({ state: "hidden", timeout: 5000 });
    assert.deepEqual(savedDisplayRef.current, ["first_resident", "checkin_7", "event_mwund6pf"]);
    const afterHomeSave = await inspectHonorBoard(authPage);
    assert.equal(afterHomeSave.filledCount, 3);
    assert.deepEqual(
      afterHomeSave.slots.slice(0, 3).map((s) => s.honorId),
      ["first_resident", "checkin_7", "event_mwund6pf"],
    );

    // Sync #13: Navigate to /account -> verify passport reflects home edit
    await authPage.goto(`${BASE_URL}/account`, { waitUntil: "domcontentloaded" });
    await authPage.locator(".account-permit-honor-manage").waitFor({ state: "visible", timeout: 10000 });
    assert.match(await authPage.locator(".account-permit-honor-manage").innerText(), /3\s*\/\s*8/);

    // Sync #15: Edit draft on /account WITHOUT saving -> return to home -> home must NOT reflect unsaved draft
    await authPage.locator(".account-permit-honor-manage").click();
    await dialog.waitFor({ state: "visible", timeout: 5000 });
    await authPage.locator(".account-honor-library-card", { hasText: "百日相伴" }).click();
    await dialog.getByRole("button", { name: "应用到居住许可" }).click();
    await dialog.waitFor({ state: "hidden", timeout: 5000 });
    assert.match(await authPage.locator(".account-permit-honor-manage").innerText(), /4\s*\/\s*8/);
    // Navigate home without clicking "保存更改"
    await authPage.goto(`${BASE_URL}/`, { waitUntil: "domcontentloaded" });
    await authPage.locator('.home-honors-board[data-honors-mode="logged-in"]').waitFor({ state: "visible", timeout: 10000 });
    assert.equal((await inspectHonorBoard(authPage)).filledCount, 3, "Unsaved /account draft must not affect home");

    // Sync #14: Go to /account, edit + SAVE -> return to home -> home reflects saved config
    await authPage.goto(`${BASE_URL}/account`, { waitUntil: "domcontentloaded" });
    await authPage.locator(".account-permit-honor-manage").waitFor({ state: "visible", timeout: 10000 });
    await authPage.locator(".account-permit-honor-manage").click();
    await dialog.waitFor({ state: "visible", timeout: 5000 });
    await authPage.locator(".account-honor-library-card", { hasText: "百日相伴" }).click();
    await dialog.getByRole("button", { name: "应用到居住许可" }).click();
    await dialog.waitFor({ state: "hidden", timeout: 5000 });
    await authPage.getByRole("button", { name: "保存所有信息" }).click();
    await authPage.locator("text=已保存").waitFor({ state: "visible", timeout: 5000 });
    assert.deepEqual(savedDisplayRef.current, ["first_resident", "checkin_7", "event_mwund6pf", "checkin_100"]);

    await authPage.goto(`${BASE_URL}/`, { waitUntil: "domcontentloaded" });
    await authPage.locator('.home-honors-board[data-honors-mode="logged-in"]').waitFor({ state: "visible", timeout: 10000 });
    const afterAccountSave = await inspectHonorBoard(authPage);
    assert.equal(afterAccountSave.filledCount, 4, "Home must reflect saved /account honors");
    assert.deepEqual(
      afterAccountSave.slots.slice(0, 4).map((s) => s.honorId),
      ["first_resident", "checkin_7", "event_mwund6pf", "checkin_100"],
    );

    // Weekly pick alt="" check
    const weeklyImgAlt = await authPage.locator(".home-weekly-cover img").getAttribute("alt");
    assert.equal(weeklyImgAlt, "", "Weekly pick cover image should use decorative alt=''");

    // bfcache pageshow restore syncs sign-out state without leaving private honors/dates
    accountStateOverrideRef.current = false;
    await authPage.evaluate(() => {
      window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
    });
    await authPage.locator(".home-welcome-login-btn").waitFor({ state: "visible", timeout: 5000 });
    const afterBfcache = await inspectHonorBoard(authPage);
    assert.equal(afterBfcache.mode, "guest", "bfcache restore must switch honors board to guest mode");
    assert.equal(
      afterBfcache.slots.every((s) => s.dateText === null),
      true,
      "bfcache restore must clear private honor dates",
    );

    // Dynamics click opens event detail modal for targetEventId
    const firstDynamic = authPage.locator(".home-dynamics-item").first();
    const targetEventId = await firstDynamic.getAttribute("data-dynamic-event-id");
    assert(targetEventId, "Missing dynamic event id");
    await firstDynamic.click();
    const eventModal = authPage.locator(`.event-modal[aria-labelledby="event-title-${targetEventId}"]`);
    await eventModal.waitFor({ state: "visible", timeout: 10000 });
    await eventModal.locator(".person-modal-close").click();
    await eventModal.waitFor({ state: "hidden", timeout: 5000 });

    report.interactions.honorsErrorInsideDialogAndRetry = true;
    report.interactions.honorsAccountBidirectionalSync = true;
    report.interactions.dynamicsJumpHighlight = targetEventId;
    report.interactions.bfcacheSignOutSync = true;
    await authCtx.close();
  }

  // 7. Weekly pick clock skew + sleep/wake cross-week update
  {
    const clockCtx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const clockPage = await clockCtx.newPage();
    clockPage.on("pageerror", (err) => report.errors.push(`weekly-clock: ${err.message}`));

    let weeklyFetchCount = 0;
    let weekFlipped = false;
    const oldWeekPick = {
      weekKey: "2026-12-07",
      video: {
        id: "video_old_week",
        bvid: "BV1rmUkYDEzT",
        title: "上一周推荐视频",
        date: "2024-11-17",
        bilibiliUrl: "https://www.bilibili.com/video/BV1rmUkYDEzT",
        coverImage: "/images/videos/video-mt480yoz-53f6301f/cover.jpg",
        sourceLabel: "Bilibili",
      },
    };
    const newWeekPick = {
      weekKey: "2026-12-14",
      video: {
        id: "video_new_week",
        bvid: "BV1NxgAzbEHc",
        title: "跨周唤醒后的新推荐视频",
        date: "2025-07-17",
        bilibiliUrl: "https://www.bilibili.com/video/BV1NxgAzbEHc",
        coverImage: "/images/videos/video-mt4831oo-168324a9/cover.jpg",
        sourceLabel: "Bilibili",
      },
    };

    const clientMondayMs = new Date("2026-12-14T00:00:05+08:00").getTime();
    const serverSundayMs = new Date("2026-12-13T23:59:58+08:00").getTime();
    const serverMondayMs = new Date("2026-12-14T00:00:02+08:00").getTime();
    const nextMondayMs = new Date("2026-12-21T00:00:00+08:00").getTime();

    await clockPage.addInitScript((fixedNow) => {
      window.sessionStorage.setItem("niuren-home-login-prompt-dismissed", "1");
      const RealDate = Date;
      let virtualNow = fixedNow;
      window.__advanceClock = (deltaMs) => { virtualNow += deltaMs; };
      class MockDate extends RealDate {
        constructor(...args) {
          if (args.length === 0) super(virtualNow);
          else super(...args);
        }
        static now() { return virtualNow; }
      }
      window.Date = MockDate;
    }, clientMondayMs);

    await setupRoutes(clockPage, {
      loggedIn: true,
      communityEnabled: true,
      weeklyPickHandler: async (route) => {
        weeklyFetchCount += 1;
        if (!weekFlipped) {
          await route.fulfill({
            json: {
              pick: oldWeekPick,
              serverNowMs: serverSundayMs,
              nextSwitchAtMs: new Date("2026-12-14T00:00:00+08:00").getTime(),
            },
          });
        } else {
          await route.fulfill({
            json: {
              pick: newWeekPick,
              serverNowMs: serverMondayMs,
              nextSwitchAtMs: nextMondayMs,
            },
          });
        }
      },
    });

    await clockPage.goto(`${BASE_URL}/`, { waitUntil: "domcontentloaded" });
    await clockPage.locator(".home-weekly-card").waitFor({ state: "visible", timeout: 10000 });
    await clockPage.waitForTimeout(1200);
    assert(
      weeklyFetchCount <= 2,
      `Clock skew caused high-frequency weekly-pick loop: ${weeklyFetchCount} requests in 1.2s`,
    );

    weekFlipped = true;
    await clockPage.evaluate(() => {
      window.__advanceClock(10_000);
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await clockPage.locator(".home-weekly-title", { hasText: "跨周唤醒后的新推荐视频" }).waitFor({
      state: "visible",
      timeout: 5000,
    });
    report.interactions.weeklyClockSkewFetches = weeklyFetchCount;
    report.interactions.weeklySleepWakeUpdated = true;
    await clockCtx.close();
  }

  assert.equal(report.errors.length, 0, `Page errors: ${report.errors.join("; ")}`);
  await fs.writeFile(path.join(OUTPUT_DIR, "report.json"), JSON.stringify(report, null, 2));
  console.log(
    JSON.stringify({
      ok: true,
      desktop: Object.keys(report.desktop),
      tablet: report.tablet,
      mobile: Object.keys(report.mobile),
      honorsV2: report.honorsV2,
      accountGetCountOnInit: report.accountGetCountOnInit,
      interactions: report.interactions,
    }),
  );
} finally {
  await browser.close();
}
