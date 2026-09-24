import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chromium } from "playwright";

const baseUrl = process.env.STUDIO_UI_URL ?? "http://127.0.0.1:3000";
const studioPath = process.env.STUDIO_UI_PATH ?? "/danmu/studio";
const studioPassword = process.env.STUDIO_UI_PASSWORD;
const studioOrigin = process.env.STUDIO_UI_ORIGIN ?? new URL(baseUrl).origin;
const captureDir = process.env.STUDIO_UI_CAPTURE_DIR;
const fontFile = process.env.STUDIO_UI_FONT_FILE;
const now = Date.now();
const bootstrapChats = Array.from({ length: 7 }, (_, index) => ({
  eventType: "chat",
  priority: "normal",
  id: `bootstrap-${index}`,
  sourceMessageId: `source-${index}`,
  sourcePushMessageId: null,
  roomId: "room-1",
  sessionId: "session-1",
  occurredAt: new Date(now - (index + 1) * 2_000).toISOString(),
  sender: { uid: String(index), name: `用户${index + 1}`, avatar: null },
  content: `这是一条用于移动端验收的实时消息 ${index + 1}`,
  fanBadge: null,
}));

const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  if (fontFile) {
    const font = readFileSync(fontFile);
    await page.route("**/studio-preview-font.otf", (route) => route.fulfill({
      body: font, contentType: "font/otf",
    }));
  }
  await page.addInitScript(() => {
    class MockEventSource extends EventTarget {
      static CONNECTING = 0;
      static OPEN = 1;
      static CLOSED = 2;
      readyState = MockEventSource.CONNECTING;
      closed = false;
      onopen = null;
      onerror = null;
      constructor(url) {
        super();
        this.url = url;
        window.__studioEventSource = this;
        setTimeout(() => {
          this.readyState = MockEventSource.OPEN;
          this.onopen?.(new Event("open"));
          this.emit("chat", {
            event_type: "chat", id: "live-1", source_message_id: "live-source-1",
            source_push_message_id: null, room_id: "room-1", session_id: "session-1",
            occurred_at: new Date().toISOString(), sender: { uid: "88", name: "实时用户" },
            content: "主播前面有人",
          }, "event-1");
        }, 20);
      }
      emit(type, data, id = "") {
        this.dispatchEvent(new MessageEvent(type, { data: JSON.stringify(data), lastEventId: id }));
      }
      close() { this.closed = true; this.readyState = MockEventSource.CLOSED; }
    }
    Object.defineProperty(window, "EventSource", { configurable: true, value: MockEventSource });
    Object.defineProperty(navigator, "wakeLock", {
      configurable: true,
      value: { request: async () => ({ released: false, addEventListener() {}, release: async () => {} }) },
    });
  });
  await page.route("**/api/v1/danmu/studio/bootstrap", (route) => route.fulfill({
    json: {
      generatedAt: new Date().toISOString(),
      room: { roomId: "116864", anchorName: "主播", liveStatus: "live", collectorStatus: "listening", title: "户外直播", category: "户外", lastMessageAt: new Date().toISOString() },
      session: { status: "active", startedAt: new Date(now - 3_600_000).toISOString(), endedAt: null, title: "户外直播" },
      messageCount: null,
      chats: bootstrapChats,
    },
  }));

  await page.goto(`${baseUrl}${studioPath}?studioDebug=1`, { waitUntil: "domcontentloaded" });
  if (new URL(page.url()).pathname === "/danmu/studio/login") {
    assert.ok(studioPassword, "STUDIO_UI_PASSWORD is required when the Studio login page is enabled");
    assert.equal(await page.locator("#studio-password").getAttribute("type"), "password");
    const login = await page.request.post(`${baseUrl}/api/v1/danmu/studio/login`, {
      form: { password: studioPassword },
      headers: { Origin: studioOrigin },
      maxRedirects: 0,
    });
    assert.equal(login.status(), 303, "Studio password login must redirect after success");
    await page.goto(`${baseUrl}${studioPath}?studioDebug=1`, { waitUntil: "domcontentloaded" });
  }
  await page.waitForFunction(() => document.querySelectorAll(".studio-feed-row").length >= 8);
  if (fontFile) {
    await page.addStyleTag({ content: '@font-face { font-family: "StudioVisual"; src: url("/studio-preview-font.otf") format("opentype"); } body { font-family: "StudioVisual", sans-serif !important; }' });
    await page.evaluate(() => document.fonts.load('14px "StudioVisual"', "上头条大额礼物实时弹幕"));
  }
  if (captureDir) await page.addStyleTag({ content: "nextjs-portal { display: none !important; }" });

  assert.equal(await page.locator(".site-header").count(), 0, "Studio must not render the site header");
  assert.equal(await page.locator(".site-footer").count(), 0, "Studio must not render the site footer");
  assert.equal(await page.locator(".music-player").count(), 0, "Studio must not render the music player");
  assert.equal(await page.locator(".site-doodles").count(), 0, "Studio must not render site decorations");

  const layout = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    viewportWidth: window.innerWidth,
    visibleRows: [...document.querySelectorAll(".studio-feed-row")]
      .filter((element) => element.getBoundingClientRect().top < window.innerHeight).length,
    controls: [...document.querySelectorAll(".studio-controls button")].map((element) => {
      const rect = element.getBoundingClientRect();
      return { width: rect.width, height: rect.height };
    }),
    feedOverflow: getComputedStyle(document.querySelector(".studio-feed")).overflowY,
  }));
  assert.equal(layout.scrollWidth, layout.viewportWidth, "390px layout must not overflow horizontally");
  assert.ok(layout.visibleRows >= 5, `expected at least 5 visible messages, got ${layout.visibleRows}`);
  assert.ok(layout.controls.every(({ width, height }) => width >= 44 && height >= 44), "all main controls must be at least 44px");
  assert.notEqual(layout.feedOverflow, "auto", "feed must not create a nested scroll container");

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  await page.locator('.studio-priority-group.is-paid .studio-priority-heading').waitFor();
  assert.equal(await page.locator('.studio-priority-group.is-paid .studio-priority-heading').textContent(), "上头条");
  assert.equal(await page.locator('.studio-priority-group.is-gift .studio-priority-heading').textContent(), "大额礼物");
  assert.equal(await page.locator('.studio-atmosphere-heading').textContent(), "实时弹幕");
  assert.equal(await page.locator('.studio-paid-card').count(), 0);
  assert.equal(await page.locator('.studio-gift-card').count(), 0);
  assert.equal(await page.locator('.studio-atmosphere').evaluate((element) => Math.round(element.getBoundingClientRect().height)), 60);
  if (captureDir) await page.screenshot({ path: `${captureDir}/studio-empty-1440.png`, fullPage: false, animations: "disabled" });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  await page.waitForFunction(() => document.querySelectorAll('.studio-priority-heading').length === 0);
  assert.equal(await page.locator('.studio-priority-heading').count(), 0);
  assert.equal(await page.locator('.studio-atmosphere-heading').count(), 0);

  await page.locator(".studio-controls button").first().click();
  await page.evaluate(() => window.__studioEventSource.emit("chat", {
    event_type: "chat", id: "paused-1", source_message_id: "paused-source-1",
    source_push_message_id: null, room_id: "room-1", session_id: "session-1",
    occurred_at: new Date().toISOString(), sender: { uid: "99", name: "暂停测试" }, content: "暂停时进入缓冲",
  }, "event-2"));
  await page.getByText(/已暂停 · 1 条新事件/).waitFor();
  assert.equal(await page.evaluate(() => window.__studioEventSource.closed), false, "pause must not close EventSource");

  await page.locator(".studio-controls button").first().click();
  await page.locator(".studio-pending-button").click();
  await page.locator(".studio-feed-row").getByText("暂停时进入缓冲", { exact: true }).waitFor();

  await page.evaluate(() => {
    window.__studioEventSource.emit("gift", {
      event_type: "gift", id: "gift-1", occurred_at: new Date().toISOString(),
      sender: { uid: "66", name: "礼物用户" },
      gift: { item_type: 14, name: "金魔法杖", count: 1, total_huya_coin: 300 },
    }, "event-3");
    window.__studioEventSource.emit("paid_message_snapshot", {
      event_type: "paid_message_snapshot",
      items: [{ source_message_id: "paid-1", sender: { uid: "55", name: "头条用户" }, target: { uid: "1", name: "主播" }, content: "请看这条上头条", payment: { huya_coin: 500 }, display: { level: 2, total_sec: 30, remaining_sec: 30, expire_at: new Date(Date.now() + 30_000).toISOString() } }],
    });
  });
  await page.locator(".studio-priority-area .studio-paid-head strong").first().waitFor();
  await page.getByText(/大额礼物 · 礼物用户/).first().waitFor();
  await page.getByRole("button", { name: "上头条：显示" }).click();
  assert.equal(await page.locator(".studio-priority-group.is-paid").count(), 0);
  assert.equal(await page.locator(".studio-priority-group.is-gift").count(), 1);
  await page.getByRole("button", { name: "礼物：显示" }).click();
  assert.equal(await page.locator(".studio-priority-area").count(), 0);
  assert.equal(await page.locator(".studio-feed-row.is-gift").count(), 0);
  assert.ok(await page.locator(".studio-feed-row:not(.is-gift)").count() > 0);
  assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem("studio-visibility-v1"))), { paid: false, gift: false });
  await page.getByRole("button", { name: "上头条：隐藏" }).click();
  await page.getByRole("button", { name: "礼物：隐藏" }).click();
  assert.equal(await page.locator(".studio-priority-group.is-paid .studio-paid-card").count(), 1);
  assert.equal(await page.locator(".studio-priority-group.is-gift .studio-gift-card").count(), 1);

  const wakeButton = page.getByRole("button", { name: /屏幕常亮/ });
  await wakeButton.click();
  await page.getByRole("button", { name: "屏幕常亮：已开启" }).waitFor();

  await page.screenshot({ path: "/tmp/studio-v2-mobile.png", fullPage: false, animations: "disabled" });

  async function emitPaid(count, { longFirst = false, expiringFirst = false } = {}) {
    await page.evaluate(({ count, longFirst, expiringFirst }) => {
      const items = Array.from({ length: count }, (_, index) => ({
        source_message_id: `paid-${index}`,
        sender: { uid: String(index), name: `头条用户${index + 1}` },
        target: null,
        content: longFirst && index < 2 ? "这是一条需要完整阅读的上头条消息。".repeat(12).slice(0, 160) : `上头条内容 ${index + 1}`,
        payment: { huya_coin: 500 + index * 100 },
        display: {
          level: 2,
          total_sec: 300,
          remaining_sec: 300,
          expire_at: new Date(Date.now() + (expiringFirst && index === 0 ? 3_000 : 300_000)).toISOString(),
        },
      }));
      window.__studioEventSource.emit("paid_message_snapshot", { items });
    }, { count, longFirst, expiringFirst });
    await page.waitForFunction((expected) => document.querySelectorAll(".studio-priority-area .studio-paid-card").length === Math.min(expected, matchMedia("(min-width: 1024px)").matches ? 3 : 2), count);
    if (count) {
      const firstContent = longFirst
        ? "这是一条需要完整阅读的上头条消息。".repeat(12).slice(0, 160)
        : "上头条内容 1";
      await page.waitForFunction((expected) => document.querySelector(".studio-priority-area .studio-paid-content")?.textContent === expected, firstContent);
    }
  }

  await emitPaid(1);
  assert.equal(await page.locator(".studio-priority-area .studio-paid-card").count(), 1);
  assert.equal(await page.getByRole("button", { name: /还有 \d+ 条上头条/ }).count(), 0);
  await emitPaid(2);
  assert.equal(await page.locator(".studio-priority-area .studio-paid-card").count(), 2);
  assert.equal(await page.getByRole("button", { name: /还有 \d+ 条上头条/ }).count(), 0);
  await emitPaid(5);
  await page.getByRole("button", { name: /还有 3 条上头条/ }).click();
  assert.equal(await page.locator(".studio-drawer-list .studio-paid-card").count(), 5);
  assert.equal(await page.locator(".studio-drawer-list .studio-paid-card.is-full").count(), 5);
  await emitPaid(6, { expiringFirst: true });
  await page.waitForFunction(() => document.querySelectorAll(".studio-drawer-list .studio-paid-card").length === 6);
  await page.waitForFunction(() => document.querySelectorAll(".studio-drawer-list .studio-paid-card").length === 5);
  assert.equal(await page.locator(".studio-priority-area .studio-paid-card").count(), 2);
  await page.locator(".studio-drawer-list .studio-paid-card").first().click();
  assert.equal(await page.locator(".studio-drawer-list .studio-paid-card").count(), 4);
  await emitPaid(0);
  await page.keyboard.press("Escape");
  await page.locator(".studio-drawer-layer").waitFor({ state: "detached" });

  await page.evaluate(() => {
    for (let index = 0; index < 20; index += 1) {
      window.__studioEventSource.emit("chat", {
        id: `visual-chat-${index}`, room_id: "room-1", session_id: "session-1",
        source_message_id: `visual-source-${index}`, source_push_message_id: null,
        occurred_at: new Date().toISOString(), sender: { uid: String(index), name: `弹幕用户${index + 1}` },
        content: `实时弹幕 ${index + 1}`, fan_badge: null,
      });
    }
  });
  await page.waitForFunction(() => document.querySelectorAll(".studio-feed-row:not(.is-gift)").length >= 20);

  const visualResults = [];
  for (const [width, height] of [[390, 844]]) {
    await page.setViewportSize({ width, height });
    await emitPaid(10);
    await page.evaluate((viewportWidth) => {
      for (let index = 0; index < 10; index += 1) {
        window.__studioEventSource.emit("gift", {
          id: `visual-gift-${viewportWidth}-${index}`, occurred_at: new Date().toISOString(),
          sender: { uid: String(index), name: `礼物用户${index + 1}` },
          gift: { item_type: 14, name: "金魔法杖", count: 1, total_huya_coin: 300 + index * 100 },
        });
      }
      for (let index = 0; index < 20; index += 1) {
        window.__studioEventSource.emit("chat", {
          id: `visual-chat-${viewportWidth}-${index}`, room_id: "room-1", session_id: "session-1",
          source_message_id: `visual-source-${viewportWidth}-${index}`, source_push_message_id: null,
          occurred_at: new Date().toISOString(), sender: { uid: String(index), name: `弹幕用户${index + 1}` },
          content: `实时弹幕 ${index + 1}`, fan_badge: null,
        });
      }
    }, width);
    await page.waitForFunction(() => document.querySelectorAll(".studio-feed-row.is-gift").length >= 10);
    await page.getByRole("button", { name: /还有 9 个大额礼物/ }).waitFor();
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForFunction(() => window.scrollY === 0);
    const defaultMetrics = await page.evaluate(() => {
      const priority = document.querySelector(".studio-priority-area");
      return {
        priorityHeight: priority.getBoundingClientRect().height,
        priorityPosition: getComputedStyle(priority).position,
        priorityOverflowY: getComputedStyle(priority).overflowY,
        visibleChatRows: [...document.querySelectorAll(".studio-feed-row:not(.is-gift)")]
          .filter((element) => {
            const rect = element.getBoundingClientRect();
            return rect.top < innerHeight && rect.bottom > 58;
          }).length,
        paidCards: priority.querySelectorAll(".studio-paid-card").length,
        giftCards: priority.querySelectorAll(".studio-gift-card").length,
        contentFits: priority.lastElementChild.getBoundingClientRect().bottom <= priority.getBoundingClientRect().bottom + 1,
        scrollWidth: document.documentElement.scrollWidth,
      };
    });
    assert.ok(defaultMetrics.priorityHeight <= height * 0.4, `priority exceeds 40svh at ${width}px`);
    assert.ok(defaultMetrics.visibleChatRows >= 4, `too few visible chat rows at ${width}px`);
    assert.equal(defaultMetrics.priorityPosition, "static");
    assert.notEqual(defaultMetrics.priorityOverflowY, "auto");
    assert.equal(defaultMetrics.paidCards, 2);
    assert.equal(defaultMetrics.giftCards, 1);
    assert.equal(defaultMetrics.contentFits, true, `priority content is clipped at ${width}px`);
    assert.equal(defaultMetrics.scrollWidth, width);
    await page.evaluate(() => window.scrollTo({ top: 500, behavior: "instant" }));
    await page.waitForFunction(() => window.scrollY >= 400);
    assert.ok(await page.locator(".studio-priority-area").evaluate((element) => element.getBoundingClientRect().bottom < 58), "priority must scroll above chat");
    assert.equal(await page.locator(".studio-topbar").evaluate((element) => element.getBoundingClientRect().top), 0);
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    await page.evaluate(() => document.activeElement?.blur());
    if (captureDir) await page.screenshot({ path: `${captureDir}/studio-priority-${width}-default.png`, animations: "disabled" });

    await page.getByRole("button", { name: /还有 8 条上头条/ }).click();
    assert.equal(await page.locator(".studio-drawer-list .studio-paid-card").count(), 10);
    const paidDrawer = await page.evaluate(() => {
      const drawer = document.querySelector(".studio-drawer");
      return { maxHeight: getComputedStyle(drawer).maxHeight, scrollable: drawer.scrollHeight > drawer.clientHeight,
        overflowY: getComputedStyle(drawer).overflowY, documentLocked: document.body.style.position === "fixed" && document.documentElement.style.overflow === "hidden" };
    });
    assert.equal(paidDrawer.overflowY, "auto");
    assert.equal(paidDrawer.documentLocked, true);
    assert.equal(paidDrawer.scrollable, true);
    if (captureDir) await page.screenshot({ path: `${captureDir}/studio-priority-${width}-paid.png`, animations: "disabled" });
    await page.keyboard.press("Escape");
    await page.locator(".studio-drawer-layer").waitFor({ state: "detached" });

    await page.getByRole("button", { name: /还有 9 个大额礼物/ }).click();
    assert.equal(await page.locator(".studio-drawer-list .studio-gift-card").count(), 10);
    const giftDrawer = await page.evaluate(() => {
      const drawer = document.querySelector(".studio-drawer");
      return { maxHeight: getComputedStyle(drawer).maxHeight, scrollable: drawer.scrollHeight > drawer.clientHeight,
        overflowY: getComputedStyle(drawer).overflowY, documentLocked: document.body.style.position === "fixed" && document.documentElement.style.overflow === "hidden" };
    });
    assert.equal(giftDrawer.overflowY, "auto");
    assert.equal(giftDrawer.documentLocked, true);
    if (captureDir) await page.screenshot({ path: `${captureDir}/studio-priority-${width}-gift.png`, animations: "disabled" });
    await page.locator(".studio-drawer-backdrop").click({ position: { x: 5, y: 5 } });
    await page.locator(".studio-drawer-layer").waitFor({ state: "detached" });

    await emitPaid(10, { longFirst: true });
    const longContent = "这是一条需要完整阅读的上头条消息。".repeat(12).slice(0, 160);
    const compactContent = page.locator(".studio-priority-area .studio-paid-card").first().locator(".studio-paid-content");
    assert.equal(await compactContent.evaluate((element) => getComputedStyle(element).webkitLineClamp), "3");
    assert.equal(await compactContent.textContent(), longContent);
    const longMetrics = await page.evaluate(() => {
      const priority = document.querySelector(".studio-priority-area");
      return { height: priority.getBoundingClientRect().height,
        contentFits: priority.lastElementChild.getBoundingClientRect().bottom <= priority.getBoundingClientRect().bottom + 1,
        visibleChatRows: [...document.querySelectorAll(".studio-feed-row:not(.is-gift)")]
          .filter((element) => element.getBoundingClientRect().top < innerHeight).length };
    });
    assert.equal(longMetrics.contentFits, true, `long paid content clips priority at ${width}px`);
    assert.ok(longMetrics.visibleChatRows >= 4, `long paid content hides chat at ${width}px`);
    if (captureDir) await page.screenshot({ path: `${captureDir}/studio-priority-${width}-long.png`, animations: "disabled" });
    await page.getByRole("button", { name: /还有 8 条上头条/ }).click();
    assert.equal(await page.locator(".studio-drawer-list .studio-paid-card").first().locator(".studio-paid-content").textContent(), longContent);
    assert.equal(await page.locator(".studio-drawer-list .studio-paid-card").first().locator(".studio-paid-content").evaluate((element) => getComputedStyle(element).webkitLineClamp), "none");
    await page.keyboard.press("Escape");
    await page.locator(".studio-drawer-layer").waitFor({ state: "detached" });
    visualResults.push({ viewport: `${width}x${height}`, ...defaultMetrics, longMetrics, paidDrawer, giftDrawer });
  }

  await page.getByRole("button", { name: /还有 9 个大额礼物/ }).click();
  await page.waitForFunction(() => document.querySelectorAll(".studio-drawer-list .studio-gift-card").length === 0, undefined, { timeout: 25_000 });
  assert.equal(await page.locator(".studio-priority-area .studio-gift-card").count(), 0);
  await page.keyboard.press("Escape");
  await page.locator(".studio-drawer-layer").waitFor({ state: "detached" });

  const responsiveViewports = [[390, 844], [1024, 768], [1280, 800], [1440, 900], [1920, 1080]];
  async function inspectResponsiveLayout() {
    return page.evaluate(() => {
      const workspace = document.querySelector(".studio-workspace-layout");
      const priority = document.querySelector(".studio-priority-area");
      const feed = document.querySelector(".studio-feed");
      const atmosphere = feed.querySelector(".studio-atmosphere");
      const topbar = document.querySelector(".studio-topbar");
      const status = topbar.querySelector(".studio-connection");
      const mobileStatus = status.querySelector(".studio-status-mobile");
      const desktopStatus = status.querySelector(".studio-status-desktop");
      const age = status.querySelector("small");
      const chats = [...feed.querySelectorAll(".studio-feed-row:not(.is-gift)")];
      const priorityRect = priority.getBoundingClientRect();
      const groups = [...priority.querySelectorAll(".studio-priority-group")];
      const groupRects = groups.map((group) => group.getBoundingClientRect());
      const headings = groups.map((group) => group.querySelector(".studio-priority-heading"));
      const atmosphereHeading = atmosphere.querySelector(".studio-atmosphere-heading");
      const paidCard = priority.querySelector(".studio-paid-card");
      const giftCard = priority.querySelector(".studio-gift-card");
      const feedRect = feed.getBoundingClientRect();
      const atmosphereRect = atmosphere.getBoundingClientRect();
      const firstFive = chats.slice(0, 5).map((element) => {
        const rect = element.getBoundingClientRect();
        return { top: Math.round(rect.top), bottom: Math.round(rect.bottom) };
      });
      const firstChatTop = firstFive[0]?.top ?? null;
      const fifthChatBottom = firstFive[4]?.bottom ?? null;
      return {
        display: getComputedStyle(workspace).display,
        containerWidth: Math.round(document.querySelector(".studio-v2").getBoundingClientRect().width),
        leftWidth: Math.round(priorityRect.width),
        rightWidth: Math.round(feedRect.width),
        columnGap: getComputedStyle(workspace).columnGap,
        topbarHeight: Math.round(topbar.getBoundingClientRect().height),
        mobileStatusVisible: getComputedStyle(mobileStatus).display !== "none",
        desktopStatusVisible: getComputedStyle(desktopStatus).display !== "none",
        statusAgeTop: Math.round(age.getBoundingClientRect().top),
        statusLabelTop: Math.round((getComputedStyle(desktopStatus).display === "none" ? mobileStatus : desktopStatus).getBoundingClientRect().top),
        controlSizes: [...topbar.querySelectorAll(".studio-controls button")].map((button) => {
          const rect = button.getBoundingClientRect();
          return [Math.round(rect.width), Math.round(rect.height)];
        }),
        priorityPosition: getComputedStyle(priority).position,
        priorityTop: Math.round(priorityRect.top),
        priorityHeight: Math.round(priorityRect.height),
        priorityFits: priority.lastElementChild.getBoundingClientRect().bottom <= priorityRect.bottom + 1,
        priorityFullyVisible: priorityRect.bottom <= innerHeight,
        sectionGap: groupRects.length === 2 ? Math.round(groupRects[1].top - groupRects[0].bottom) : null,
        sectionStyles: groups.map((group) => ({
          background: getComputedStyle(group).backgroundColor,
          borderWidth: getComputedStyle(group).borderTopWidth,
          radius: getComputedStyle(group).borderTopLeftRadius,
          paddingTop: getComputedStyle(group).paddingTop,
          headingVisible: Boolean(group.querySelector(".studio-priority-heading")),
          headingText: group.querySelector(".studio-priority-heading")?.textContent ?? null,
        })),
        typography: {
          heading: headings[0] ? getComputedStyle(headings[0]).fontSize : null,
          paidContent: getComputedStyle(paidCard.querySelector(".studio-paid-content")).fontSize,
          paidAmount: getComputedStyle(paidCard.querySelector(".studio-paid-head > span")).fontSize,
          paidAux: getComputedStyle(paidCard.querySelector(".studio-paid-foot")).fontSize,
          giftContent: getComputedStyle(giftCard.querySelector("p")).fontSize,
          giftAmount: getComputedStyle(giftCard.querySelector(":scope > b")).fontSize,
          paidCardHeight: Math.round(paidCard.getBoundingClientRect().height),
          giftCardHeight: Math.round(giftCard.getBoundingClientRect().height),
        },
        paidCards: priority.querySelectorAll(".studio-paid-card").length,
        giftCards: priority.querySelectorAll(".studio-gift-card").length,
        atmosphereVisible: getComputedStyle(atmosphere).display !== "none",
        atmosphereTitleVisible: Boolean(atmosphereHeading),
        atmosphereTitle: atmosphereHeading?.textContent ?? null,
        atmosphereHeight: Math.round(atmosphereRect.height),
        atmosphereTop: Math.round(atmosphereRect.top),
        atmosphereBottom: Math.round(atmosphereRect.bottom),
        overlap: priorityRect.right > feedRect.left && priorityRect.left < feedRect.right,
        feedPaddingTop: getComputedStyle(feed).paddingTop,
        feedOverflowY: getComputedStyle(feed).overflowY,
        priorityOverflowY: getComputedStyle(priority).overflowY,
        firstChatTop,
        recentFiveRange: firstChatTop === null ? null : [firstChatTop, fifthChatBottom],
        recentFiveMidpointRatio: firstChatTop === null ? null : Math.round((firstChatTop + fifthChatBottom) / 2 / innerHeight * 100),
        visibleChatRows: chats.filter((element) => {
          const rect = element.getBoundingClientRect();
          return rect.top < innerHeight && rect.bottom > topbar.getBoundingClientRect().bottom;
        }).length,
        rowWidth: Math.round(chats[0]?.getBoundingClientRect().width ?? 0),
        documentScrollHeight: document.documentElement.scrollHeight,
        viewportWidth: innerWidth,
        horizontalOverflow: document.documentElement.scrollWidth > innerWidth,
      };
    });
  }

  async function setViewport(width, height) {
    await page.setViewportSize({ width, height });
    await page.waitForFunction((desktop) => Boolean(document.querySelector(".studio-priority-heading")) === desktop, width >= 1024);
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    await page.waitForFunction(() => window.scrollY === 0);
    await page.evaluate(() => document.activeElement?.blur());
  }

  await emitPaid(2);
  await page.evaluate(() => {
    window.__studioEventSource.emit("gift", {
      id: "desktop-normal-gift", occurred_at: new Date().toISOString(),
      sender: { uid: "normal", name: "常规礼物用户" },
      gift: { item_type: 14, name: "金魔法杖", count: 1, total_huya_coin: 300 },
    });
    for (let index = 0; index < 20; index += 1) {
      window.__studioEventSource.emit("chat", {
        id: `desktop-normal-chat-${index}`, room_id: "room-1", session_id: "session-1",
        source_message_id: `desktop-normal-source-${index}`, source_push_message_id: null,
        occurred_at: new Date().toISOString(), sender: { uid: String(index), name: `弹幕用户${index + 1}` },
        content: `实时弹幕 ${index + 1}`, fan_badge: null,
      });
    }
  });
  await page.waitForFunction(() => document.querySelectorAll(".studio-feed-row:not(.is-gift)").length >= 20);
  const normalResults = [];
  for (const [width, height] of responsiveViewports) {
    await setViewport(width, height);
    const metrics = await inspectResponsiveLayout();
    assert.equal(metrics.horizontalOverflow, false);
    assert.equal(metrics.topbarHeight, width < 1024 ? (width <= 359 ? 102 : 58) : 46);
    assert.equal(metrics.feedOverflowY, "visible");
    assert.notEqual(metrics.priorityOverflowY, "auto");
    if (width < 1024) {
      assert.equal(metrics.atmosphereVisible, false);
      assert.equal(metrics.atmosphereTitleVisible, false);
      assert.ok(metrics.sectionStyles.every(({ headingVisible }) => !headingVisible));
      assert.equal(metrics.typography.paidContent, "14px");
      assert.equal(metrics.typography.giftContent, "15px");
      assert.equal(metrics.paidCards, 2);
      assert.equal(metrics.giftCards, 1);
      assert.equal(metrics.display, "block");
      assert.equal(metrics.mobileStatusVisible, true);
      assert.equal(metrics.desktopStatusVisible, false);
      assert.ok(metrics.statusAgeTop > metrics.statusLabelTop);
      assert.ok(metrics.controlSizes.every(([buttonWidth, buttonHeight]) => buttonWidth === 44 && buttonHeight === 44));
      assert.equal(metrics.priorityPosition, "static");
      assert.ok(metrics.visibleChatRows >= 4);
    } else {
      assert.equal(metrics.atmosphereVisible, true);
      assert.equal(metrics.atmosphereTitleVisible, true);
      assert.equal(metrics.atmosphereTitle, "实时弹幕");
      assert.equal(metrics.sectionGap, 16);
      assert.ok(metrics.sectionStyles.every(({ headingVisible, borderWidth, radius, paddingTop }) => headingVisible && borderWidth === "1px" && radius === "8px" && paddingTop === "8px"));
      assert.deepEqual(metrics.sectionStyles.map(({ headingText }) => headingText), ["上头条", "大额礼物"]);
      assert.equal(metrics.typography.heading, "17px");
      assert.equal(metrics.typography.paidContent, "17px");
      assert.equal(metrics.typography.paidAmount, "15px");
      assert.equal(metrics.typography.paidAux, "13px");
      assert.equal(metrics.typography.giftContent, "16px");
      assert.equal(metrics.typography.giftAmount, "15px");
      assert.equal(metrics.atmosphereHeight, 60);
      assert.equal(metrics.firstChatTop - metrics.atmosphereBottom, 24);
      assert.equal(metrics.display, "grid");
      assert.equal(metrics.mobileStatusVisible, false);
      assert.equal(metrics.desktopStatusVisible, true);
      assert.ok(Math.abs(metrics.statusAgeTop - metrics.statusLabelTop) <= 4);
      assert.ok(metrics.controlSizes.every(([buttonWidth, buttonHeight]) => buttonWidth === 36 && buttonHeight === 36));
      assert.equal(metrics.leftWidth, 340);
      assert.ok(metrics.rightWidth >= 580);
      assert.equal(metrics.priorityPosition, "sticky");
      assert.equal(metrics.overlap, false);
      assert.ok(metrics.firstChatTop >= height * 0.175);
      assert.ok(metrics.firstChatTop <= height * 0.22);
      assert.ok(metrics.recentFiveMidpointRatio >= 30 && metrics.recentFiveMidpointRatio <= 70);
      assert.ok(metrics.rowWidth <= 800);
      assert.ok(metrics.visibleChatRows >= 5);
      assert.ok(metrics.documentScrollHeight > height);
    }
    if (captureDir) await page.screenshot({ path: `${captureDir}/studio-layout-${width}-normal.png`, animations: "disabled" });
    normalResults.push({ viewport: `${width}x${height}`, ...metrics });
  }

  await setViewport(1440, 900);
  const topbarStates = [];
  async function checkTopbarState(label, showAge) {
    await page.waitForFunction((expected) => document.querySelector(".studio-status-desktop")?.textContent === expected, label);
    const result = await page.locator(".studio-topbar").evaluate((element) => ({
      height: Math.round(element.getBoundingClientRect().height),
      status: element.querySelector(".studio-status-desktop").textContent,
      ageVisible: getComputedStyle(element.querySelector(".studio-connection small")).display !== "none",
    }));
    assert.equal(result.height, 46, `${label} must keep the desktop topbar at 46px`);
    assert.equal(result.ageVisible, showAge, `${label} age visibility`);
    topbarStates.push(result);
    if (captureDir) await page.screenshot({ path: `${captureDir}/studio-topbar-1440-${topbarStates.length}-${label}.png`, animations: "disabled" });
  }
  await checkTopbarState("实时", true);
  await page.evaluate(() => {
    window.__studioEventSource.readyState = EventSource.CONNECTING;
    window.__studioEventSource.onerror?.(new Event("error"));
  });
  await checkTopbarState("重连中", false);
  await page.evaluate(() => {
    window.__studioEventSource.readyState = EventSource.CLOSED;
    window.__studioEventSource.onerror?.(new Event("error"));
  });
  await checkTopbarState("离线", false);
  await page.evaluate(() => {
    window.__studioEventSource.readyState = EventSource.OPEN;
    window.__studioEventSource.onopen?.(new Event("open"));
  });
  await page.locator(".studio-controls button").first().click();
  await checkTopbarState("暂停", false);
  await page.locator(".studio-controls button").first().click();
  await checkTopbarState("实时", true);

  await emitPaid(5, { longFirst: true });
  await page.waitForFunction(() => document.querySelectorAll(".studio-priority-area .studio-gift-card").length === 0, undefined, { timeout: 20_000 });
  await page.evaluate(() => {
    for (let index = 0; index < 6; index += 1) {
      window.__studioEventSource.emit("gift", {
        id: `desktop-six-gift-${index}`, occurred_at: new Date().toISOString(),
        sender: { uid: String(index), name: `礼物用户${index + 1}` },
        gift: { item_type: 14, name: "金魔法杖", count: 1, total_huya_coin: 300 + index * 100 },
      });
    }
    for (let index = 0; index < 30; index += 1) {
      window.__studioEventSource.emit("chat", {
        id: `desktop-thirty-chat-${index}`, room_id: "room-1", session_id: "session-1",
        source_message_id: `desktop-thirty-source-${index}`, source_push_message_id: null,
        occurred_at: new Date().toISOString(), sender: { uid: String(index), name: `弹幕用户${index + 1}` },
        content: `实时弹幕 30-${index + 1}`, fan_badge: null,
      });
    }
  });
  await page.waitForFunction(() => document.querySelectorAll(".studio-feed-row:not(.is-gift)").length >= 30);
  const intermediateResults = [];
  for (const [width, height] of responsiveViewports) {
    await setViewport(width, height);
    const metrics = await inspectResponsiveLayout();
    const desktop = width >= 1024;
    assert.equal(metrics.paidCards, desktop ? 3 : 2);
    assert.equal(metrics.giftCards, desktop ? 3 : 1);
    assert.equal(metrics.sectionGap, desktop ? 16 : 2);
    assert.ok(metrics.sectionStyles.every(({ headingVisible }) => headingVisible === desktop));
    assert.equal(metrics.atmosphereVisible, desktop);
    assert.equal(metrics.atmosphereTitleVisible, desktop);
    assert.equal(metrics.atmosphereTitle, desktop ? "实时弹幕" : null);
    assert.equal(metrics.priorityFits, true);
    assert.notEqual(metrics.priorityOverflowY, "auto");
    assert.equal(await page.getByRole("button", { name: `还有 ${desktop ? 2 : 3} 条上头条` }).count(), 1);
    assert.equal(await page.getByRole("button", { name: `还有 ${desktop ? 3 : 5} 个大额礼物` }).count(), 1);
    if (desktop) {
      assert.equal(metrics.atmosphereHeight, 60);
      assert.equal(metrics.firstChatTop - metrics.atmosphereBottom, 24);
      assert.equal(metrics.priorityFullyVisible, true);
      assert.ok(metrics.firstChatTop >= height * 0.175 && metrics.firstChatTop <= height * 0.22);
    } else {
      assert.ok(metrics.visibleChatRows >= 4);
    }
    if (captureDir) await page.screenshot({ path: `${captureDir}/studio-layout-${width}-five-paid-six-gift.png`, animations: "disabled" });
    intermediateResults.push({ viewport: `${width}x${height}`, ...metrics });
  }
  await setViewport(1440, 900);
  const typographyComparison = await page.evaluate(() => {
    const sizes = () => ({
      priority: Math.round(document.querySelector(".studio-priority-area").getBoundingClientRect().height),
      paid: Math.round(document.querySelector(".studio-priority-area .studio-paid-card").getBoundingClientRect().height),
      gift: Math.round(document.querySelector(".studio-priority-area .studio-gift-card").getBoundingClientRect().height),
    });
    const current = sizes();
    const baseline = document.createElement("style");
    baseline.textContent = `
      .studio-priority-heading { font-size: 12px !important; font-weight: 800 !important; line-height: 16px !important; }
      .studio-priority-group .studio-paid-card.is-compact .studio-paid-content { font-size: 14px !important; font-weight: 750 !important; line-height: 1.18 !important; }
      .studio-priority-group .studio-paid-head > span { font-size: 11px !important; font-weight: 850 !important; }
      .studio-priority-group .studio-paid-card.is-compact .studio-paid-foot { font-size: 11px !important; line-height: 1.2 !important; }
      .studio-priority-group .studio-paid-card.is-compact .studio-paid-foot b { font-size: 12px !important; }
      .studio-priority-group .studio-gift-card p { font-size: 15px !important; font-weight: normal !important; line-height: normal !important; }
      .studio-priority-group .studio-gift-card > b { font-size: 14px !important; }
    `;
    document.head.append(baseline);
    const previous = sizes();
    baseline.remove();
    return { current, previous };
  });

  async function inspectDrawer() {
    return page.locator(".studio-drawer").evaluate((element) => {
      const rect = element.getBoundingClientRect();
      const body = element.querySelector(".studio-drawer-body");
      const header = element.querySelector("header");
      const close = header.querySelector("button");
      const headerTop = header.getBoundingClientRect().top;
      body.scrollTop = body.scrollHeight;
      const closeRect = close.getBoundingClientRect();
      return {
        width: Math.round(rect.width), height: Math.round(rect.height),
        top: Math.round(rect.top), bottom: Math.round(innerHeight - rect.bottom),
        maxHeight: getComputedStyle(element).maxHeight,
        modalOverflowY: getComputedStyle(element).overflowY,
        bodyOverflowY: getComputedStyle(body).overflowY,
        bodyScrollable: body.scrollHeight > body.clientHeight,
        headerVisible: Math.abs(header.getBoundingClientRect().top - headerTop) < 1
          && closeRect.top >= rect.top && closeRect.bottom <= rect.bottom,
        documentLocked: document.body.style.position === "fixed" && document.documentElement.style.overflow === "hidden",
      };
    });
  }

  await emitPaid(10, { longFirst: true });
  const extremeResults = [];
  for (const [width, height] of responsiveViewports) {
    await setViewport(width, height);
    await page.evaluate((viewportWidth) => {
      for (let index = 0; index < 10; index += 1) {
        window.__studioEventSource.emit("gift", {
          id: `desktop-extreme-gift-${viewportWidth}-${index}`, occurred_at: new Date().toISOString(),
          sender: { uid: String(index), name: `礼物用户${index + 1}` },
          gift: { item_type: 14, name: "金魔法杖", count: 1, total_huya_coin: 300 + index * 100 },
        });
      }
      for (let index = 0; index < 50; index += 1) {
        window.__studioEventSource.emit("chat", {
          id: `desktop-extreme-chat-${viewportWidth}-${index}`, room_id: "room-1", session_id: "session-1",
          source_message_id: `desktop-extreme-source-${viewportWidth}-${index}`, source_push_message_id: null,
          occurred_at: new Date().toISOString(), sender: { uid: String(index), name: `弹幕用户${index + 1}` },
          content: `实时弹幕 ${viewportWidth}-${index + 1}`, fan_badge: null,
        });
      }
    }, width);
    await page.getByRole("button", { name: `还有 ${width < 1024 ? 9 : 7} 个大额礼物` }).waitFor();
    await page.waitForFunction(() => document.querySelectorAll(".studio-feed-row:not(.is-gift)").length >= 50);
    if (await page.locator(".studio-pending-button").count()) {
      await page.locator(".studio-pending-button").click();
      await page.locator(".studio-pending-button").waitFor({ state: "detached" });
    }
    await page.getByText(`实时弹幕 ${width}-50`, { exact: true }).waitFor();
    await setViewport(width, height);
    const metrics = await inspectResponsiveLayout();
    assert.equal(metrics.horizontalOverflow, false);
    assert.equal(metrics.priorityFits, true);
    assert.equal(metrics.feedOverflowY, "visible");
    assert.notEqual(metrics.priorityOverflowY, "auto");
    assert.equal(metrics.paidCards, width < 1024 ? 2 : 3);
    assert.equal(metrics.giftCards, width < 1024 ? 1 : 3);
    assert.equal(await page.getByRole("button", { name: `还有 ${width < 1024 ? 8 : 7} 条上头条` }).count(), 1);
    if (width < 1024) {
      assert.equal(metrics.priorityPosition, "static");
      assert.ok(metrics.priorityHeight <= height * 0.4);
      assert.ok(metrics.visibleChatRows >= 4);
    } else {
      assert.equal(metrics.atmosphereVisible, true);
      assert.equal(metrics.atmosphereHeight, 60);
      assert.equal(metrics.firstChatTop - metrics.atmosphereBottom, 24);
      assert.equal(metrics.leftWidth, 340);
      assert.equal(metrics.priorityPosition, "sticky");
      assert.ok(metrics.priorityHeight <= height - metrics.topbarHeight - 28);
      assert.equal(metrics.priorityFullyVisible, true);
      assert.equal(metrics.overlap, false);
      assert.ok(metrics.firstChatTop >= height * 0.175);
      assert.ok(metrics.firstChatTop <= height * 0.22);
      assert.ok(metrics.recentFiveMidpointRatio >= 30 && metrics.recentFiveMidpointRatio <= 70);
      assert.ok(metrics.visibleChatRows >= 5);
    }
    if (captureDir) await page.screenshot({ path: `${captureDir}/studio-layout-${width}-extreme.png`, animations: "disabled" });
    await page.getByRole("button", { name: `还有 ${width < 1024 ? 8 : 7} 条上头条` }).click();
    assert.equal(await page.locator(".studio-drawer-list .studio-paid-card").count(), 10);
    const paidDrawerMetrics = await inspectDrawer();
    assert.equal(paidDrawerMetrics.documentLocked, true);
    assert.equal(paidDrawerMetrics.headerVisible, true);
    if (width < 1024) {
      assert.equal(paidDrawerMetrics.bottom, 0);
      assert.equal(paidDrawerMetrics.modalOverflowY, "auto");
    } else {
      assert.equal(paidDrawerMetrics.width, 680);
      assert.ok(Math.abs(paidDrawerMetrics.top - paidDrawerMetrics.bottom) <= 1);
      assert.ok(paidDrawerMetrics.top > 40);
      assert.ok(paidDrawerMetrics.height <= Math.min(height * 0.78, 760) + 1);
      assert.equal(paidDrawerMetrics.modalOverflowY, "hidden");
      assert.equal(paidDrawerMetrics.bodyOverflowY, "auto");
      assert.equal(paidDrawerMetrics.bodyScrollable, true);
    }
    if (captureDir) await page.screenshot({ path: `${captureDir}/studio-layout-${width}-paid-drawer.png`, animations: "disabled" });
    if (width === 1024) await page.locator(".studio-drawer header button").click();
    else await page.keyboard.press("Escape");
    await page.locator(".studio-drawer-layer").waitFor({ state: "detached" });

    await page.getByRole("button", { name: `还有 ${width < 1024 ? 9 : 7} 个大额礼物` }).click();
    assert.equal(await page.locator(".studio-drawer-list .studio-gift-card").count(), 10);
    const giftDrawerMetrics = await inspectDrawer();
    assert.equal(giftDrawerMetrics.documentLocked, true);
    assert.equal(giftDrawerMetrics.headerVisible, true);
    if (width < 1024) {
      assert.equal(giftDrawerMetrics.bottom, 0);
      assert.equal(giftDrawerMetrics.modalOverflowY, "auto");
    } else {
      assert.equal(giftDrawerMetrics.width, paidDrawerMetrics.width);
      assert.ok(Math.abs(giftDrawerMetrics.top - giftDrawerMetrics.bottom) <= 1);
      assert.ok(giftDrawerMetrics.top > 40);
      assert.ok(giftDrawerMetrics.height <= Math.min(height * 0.78, 760) + 1);
      assert.equal(giftDrawerMetrics.modalOverflowY, "hidden");
      assert.equal(giftDrawerMetrics.bodyOverflowY, "auto");
      assert.equal(giftDrawerMetrics.bodyScrollable, true);
    }
    if (captureDir) await page.screenshot({ path: `${captureDir}/studio-layout-${width}-gift-drawer.png`, animations: "disabled" });
    await page.locator(".studio-drawer-backdrop").click({ position: { x: 5, y: 5 } });
    await page.locator(".studio-drawer-layer").waitFor({ state: "detached" });
    if (width >= 1024) {
      await page.evaluate(() => window.scrollTo({ top: 500, behavior: "instant" }));
      await page.waitForFunction(() => window.scrollY >= 400);
      assert.equal(await page.locator(".studio-priority-area").evaluate((element) => Math.round(element.getBoundingClientRect().top)), metrics.topbarHeight + 14);
      assert.equal(await page.locator(".studio-topbar").evaluate((element) => Math.round(element.getBoundingClientRect().top)), 0);
    }
    extremeResults.push({ viewport: `${width}x${height}`, ...metrics, paidDrawer: paidDrawerMetrics, giftDrawer: giftDrawerMetrics });
  }
  console.log(JSON.stringify({ visibleRows: layout.visibleRows, controls: layout.controls.length, horizontalOverflow: false, chromeHidden: true, visualResults, normalResults, topbarStates, intermediateResults, typographyComparison, extremeResults }, null, 2));
} finally {
  await browser.close();
}
