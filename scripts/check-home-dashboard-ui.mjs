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
const MOBILE_WIDTHS = [430, 390, 360, 320];

const MOCK_HONORS = {
  owned: [
    { id: "first_resident", unlockedAt: "2026-09-12T08:00:00.000Z", source: "signup" },
    { id: "checkin_7", unlockedAt: "2026-09-20T08:00:00.000Z", source: "checkin" },
    { id: "event_mwund6pf", unlockedAt: "2026-11-21T08:00:00.000Z", source: "event" },
  ],
  display: ["first_resident", "checkin_7"],
  collection: [
    {
      id: "first_resident",
      label: "正式入住",
      english: "RESIDENT",
      type: "sticker",
      shape: "square",
      imageUrl: "/images/account/honors/first_resident.png",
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
      imageUrl: "/images/account/honors/checkin_7.png",
      owned: true,
      unlockedAt: "2026-09-20T08:00:00.000Z",
      unlockDescription: "累计打卡 7 天",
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
    {
      id: "checkin_365",
      label: "一年同行",
      english: "ONE YEAR TOGETHER",
      type: "sticker",
      shape: "circle",
      imageUrl: "/images/account/honors/checkin_365.png",
      owned: false,
      unlockedAt: null,
      unlockDescription: "累计打卡 365 天",
      secret: false,
      progress: { current: 7, target: 365, unit: "天" },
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
  await page.route("**/api/account", async (route) => {
    const req = route.request();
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
          avatarUrl: null,
        },
        honors: noHonors
          ? { owned: [], display: [], collection: MOCK_HONORS.collection.map((h) => ({ ...h, owned: false, unlockedAt: null })) }
          : { ...MOCK_HONORS, display: savedDisplayRef.current },
      },
    });
  });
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
  mobile: {},
  scrollTraveler: {},
  interactions: {},
  accountGetCountOnInit: 0,
  errors: [],
};

try {
  // 1. Desktop matrix (1920x1080, 1440x810, 1280x800, 1024x768) + alignment + dual-mode height + music player non-overlap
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
    await page.locator(".home-honor-item").first().waitFor({ state: "visible", timeout: 10000 });
    await page.waitForTimeout(450);

    if (name === "1440x810") {
      // Regression #8: Home init GET /api/account deduplication
      report.accountGetCountOnInit = accountGetCounterRef.current;
      assert.equal(
        accountGetCounterRef.current,
        1,
        `Expected 1 deduplicated GET /api/account on home init, got ${accountGetCounterRef.current}`,
      );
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
    // Bottom 3 modules must share unified outer frame height
    assert(
      Math.abs(metrics.dynamics.height - metrics.honors.height) <= 1.5
        && Math.abs(metrics.honors.height - metrics.weekly.height) <= 1.5,
      `Desktop ${name}: bottom row card heights not unified (${metrics.dynamics.height}, ${metrics.honors.height}, ${metrics.weekly.height})`,
    );
    // No vertical card overlap between top band and bottom band
    assert.equal(
      rectsOverlap(metrics.quick, metrics.dynamics),
      false,
      `Desktop ${name}: quick card overlaps dynamics card`,
    );
    assert.equal(
      rectsOverlap(metrics.carousel, metrics.weekly),
      false,
      `Desktop ${name}: carousel card overlaps weekly card`,
    );
    if (expectSingleScreen) {
      assert(
        metrics.scrollHeight <= height + 2,
        `Desktop ${name}: expected single-screen fit <= ${height + 2}px, got ${metrics.scrollHeight}px`,
      );
      assert(
        metrics.journeyEntryLink && metrics.journeyEntryLink.bottom <= height + 1,
        `Desktop ${name}: journey entry link not fully visible in first screen (bottom=${metrics.journeyEntryLink?.bottom})`,
      );
      // Music player must not overlap Weekly Pick, Honors, or Dynamics
      assert.equal(
        rectsOverlap(metrics.musicPlayer, metrics.weekly),
        false,
        `Desktop ${name}: music player overlaps weekly pick card`,
      );
      assert.equal(
        rectsOverlap(metrics.musicPlayer, metrics.honors),
        false,
        `Desktop ${name}: music player overlaps honors card`,
      );
      assert.equal(
        rectsOverlap(metrics.musicPlayer, metrics.dynamics),
        false,
        `Desktop ${name}: music player overlaps dynamics card`,
      );
    }
    assert(
      metrics.gridChildren.every((c) => c.order === "0"),
      `Desktop ${name} must not use CSS order`,
    );

    await page.screenshot({
      path: path.join(OUTPUT_DIR, `desktop-${name}.png`),
      fullPage: false,
    });

    if (name === "1440x810") {
      await page.screenshot({
        path: path.join(OUTPUT_DIR, "desktop-1440x810-full.png"),
        fullPage: true,
      });

      // Regression #5: Desktop Tab order sanity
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
      assert(
        videoSlide.stageRatio !== null && videoSlide.stageRatio <= 1.80,
        `Video stage should not exceed 16:9 width (got ratio ${videoSlide.stageRatio})`,
      );
      assert(
        videoSlide.storyWidth !== null && videoSlide.storyWidth >= 210,
        `Story panel should remain >= 210px wide (got ${videoSlide.storyWidth}px)`,
      );
      assert.equal(videoSlide.hasWatchLink, true, "Video slide missing watch link");
      report.interactions.carouselVideoSlide = videoSlide;
    }

    report.desktop[name] = metrics;
    await context.close();
  }

  // 2. Mobile matrix (430, 390, 360, 320) + exact DOM/Visual/Tab order + full dashboard + meadow scroll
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
    await page.waitForTimeout(350);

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

    await page.screenshot({
      path: path.join(OUTPUT_DIR, `mobile-${width}.png`),
      fullPage: false,
    });

    if (width === 390) {
      // Full-page mobile Dashboard + Meadow + first Polaroid
      const mobileClipHeight = await page.evaluate(() => {
        const firstCard = document.querySelector("[data-timeline-card]");
        const rect = firstCard?.getBoundingClientRect();
        return Math.min(3600, Math.ceil((rect ? rect.bottom + window.scrollY : 2900) + 60));
      });
      await page.screenshot({
        path: path.join(OUTPUT_DIR, "mobile-390-dashboard-full.png"),
        fullPage: true,
        clip: { x: 0, y: 0, width: 390, height: mobileClipHeight },
      });

      // Regression #4: Mobile real keyboard Tab order strictly matches visual order
      const mobileTabOrder = await collectTabModuleOrder(page);
      report.interactions.mobileTabOrder = mobileTabOrder;
      assert.deepEqual(
        mobileTabOrder.slice(0, 8),
        ["welcome", "carousel", "quick", "timeMachine", "cinema", "dynamics", "honors", "weekly"],
        `Mobile 390px Tab order mismatch: ${mobileTabOrder.join(" -> ")}`,
      );

      // Mobile meadow + roadmap scroll screenshot
      await page.evaluate((y) => window.scrollTo(0, y), Math.max(0, (mobileMetrics.tops.meadow ?? 2200) - 60));
      await page.waitForTimeout(300);
      await page.screenshot({
        path: path.join(OUTPUT_DIR, "meadow-roadmap-mobile-scroll.png"),
        fullPage: false,
      });
    }

    report.mobile[width] = mobileMetrics;
    await context.close();
  }

  // 3. Guest + Xiaoniushu unavailable + No honors state screenshots & assertions
  {
    const guestCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const guestPage = await guestCtx.newPage();
    guestPage.on("pageerror", (err) => report.errors.push(`guest: ${err.message}`));
    await setupRoutes(guestPage, { loggedIn: false, communityEnabled: false });
    await guestPage.addInitScript(() => {
      window.sessionStorage.setItem("niuren-home-login-prompt-dismissed", "1");
    });

    await guestPage.goto(`${BASE_URL}/`, { waitUntil: "domcontentloaded" });
    await guestPage.locator(".home-welcome-login-btn").waitFor({ state: "visible", timeout: 10000 });
    assert.equal(await guestPage.locator(".home-welcome-niuid").count(), 0, "Guest must not show fake NIUID");
    assert.equal(
      await guestPage.locator(".home-honor-item:not(.is-sample)").count(),
      0,
      "Guest must not show real owned honors",
    );
    assert.equal(await guestPage.locator(".home-honors-sample-tag").count(), 1, "Guest must show sample tag");

    const xnsTile = guestPage.locator('[data-quick-entry="xiaoniushu"]');
    assert.equal(await xnsTile.evaluate((el) => el.tagName), "DIV", "Disabled Xiaoniushu must not be an anchor");
    assert.equal(await xnsTile.getAttribute("aria-disabled"), null, "Static div must not misuse aria-disabled");
    assert.equal(await guestPage.locator('[data-quick-placeholder="slot-2"]').getAttribute("aria-disabled"), null);

    await guestPage.screenshot({ path: path.join(OUTPUT_DIR, "state-guest.png"), fullPage: false });
    await guestPage.locator(".home-dash-quick").screenshot({
      path: path.join(OUTPUT_DIR, "state-xiaoniushu-disabled.png"),
    });
    report.interactions.guestAndDisabledQuickLink = true;
    await guestCtx.close();
  }

  {
    const noHonorCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const noHonorPage = await noHonorCtx.newPage();
    noHonorPage.on("pageerror", (err) => report.errors.push(`no-honors: ${err.message}`));
    await setupRoutes(noHonorPage, { loggedIn: true, communityEnabled: true, noHonors: true });
    await noHonorPage.addInitScript(() => {
      window.sessionStorage.setItem("niuren-home-login-prompt-dismissed", "1");
    });
    await noHonorPage.goto(`${BASE_URL}/`, { waitUntil: "domcontentloaded" });
    await noHonorPage.locator(".home-honors-empty").waitFor({ state: "visible", timeout: 10000 });
    await noHonorPage.screenshot({ path: path.join(OUTPUT_DIR, "state-no-honors.png"), fullPage: false });
    report.interactions.noHonorsState = true;
    await noHonorCtx.close();
  }

  // 4. Honor save error INSIDE dialog + retry success + Dynamics jump/highlight + bfcache sync
  {
    const authCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const authPage = await authCtx.newPage();
    authPage.on("pageerror", (err) => report.errors.push(`auth: ${err.message}`));
    const savedDisplayRef = { current: [...MOCK_HONORS.display] };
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
    await authPage.locator(".home-honor-item").first().waitFor({ state: "visible", timeout: 10000 });

    // Open Honor dialog & screenshot
    await authPage.getByRole("button", { name: "编辑展示荣誉" }).click();
    const dialog = authPage.locator(".account-honor-dialog");
    await dialog.waitFor({ state: "visible", timeout: 5000 });
    await authPage.screenshot({ path: path.join(OUTPUT_DIR, "state-honor-dialog.png"), fullPage: false });

    // Regression #6: Save failure shows error INSIDE dialog & preserves selection, retry succeeds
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
    await authPage.screenshot({ path: path.join(OUTPUT_DIR, "state-honor-save-error.png"), fullPage: false });

    // Retry succeeds
    failHonorSaveRef.current = false;
    await authPage.getByRole("button", { name: "应用到居住许可" }).click();
    await dialog.waitFor({ state: "hidden", timeout: 5000 });
    assert.deepEqual(savedDisplayRef.current, ["first_resident", "checkin_7", "event_mwund6pf"]);
    assert.equal(await authPage.locator(".home-honor-item").count(), 3);

    // Weekly pick alt="" check
    const weeklyImgAlt = await authPage.locator(".home-weekly-cover img").getAttribute("alt");
    assert.equal(weeklyImgAlt, "", "Weekly pick cover image should use decorative alt=''");

    // Regression #7: bfcache pageshow restore syncs sign-out state
    accountStateOverrideRef.current = false;
    await authPage.evaluate(() => {
      window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
    });
    await authPage.locator(".home-welcome-login-btn").waitFor({ state: "visible", timeout: 5000 });
    assert.equal(await authPage.locator(".home-honors-guest").count(), 1, "bfcache restore must clear signed-out honors");

    // Dynamics cross-route jump & highlight on /journey
    const firstDynamic = authPage.locator(".home-dynamics-item").first();
    const targetEventId = await firstDynamic.getAttribute("data-dynamic-event-id");
    assert(targetEventId, "Missing dynamic event id");
    await firstDynamic.click();
    await authPage.waitForURL((url) => url.pathname === "/journey", { timeout: 10000 });
    const targetCard = authPage.locator(`[data-timeline-card="${targetEventId}"]`);
    await targetCard.waitFor({ state: "visible", timeout: 10000 });
    assert.equal(await targetCard.getAttribute("data-timeline-highlighted"), "true");

    report.interactions.honorsErrorInsideDialogAndRetry = true;
    report.interactions.dynamicsJumpHighlight = targetEventId;
    report.interactions.bfcacheSignOutSync = true;
    await authCtx.close();
  }

  // 5. Regression #1 & #2: Weekly pick clock skew (no high-frequency fetch loop) + sleep/wake cross-week update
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

    // Simulate client clock 5 seconds ahead of next Beijing Monday 00:00 while server is still Sunday 23:59:58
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

    // Now simulate sleep across Monday 00:00 + wake via visibilitychange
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
      mobile: Object.keys(report.mobile),
      accountGetCountOnInit: report.accountGetCountOnInit,
      interactions: report.interactions,
    }),
  );
} finally {
  await browser.close();
}
