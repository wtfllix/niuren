/**
 * Brand V1 首页 Header 底板 + 音乐播放器按钮视觉验收。
 *
 * 用法（需先运行 `npm run dev`，默认 http://127.0.0.1:3000，可用 HOME_REVIEW_URL 覆盖）：
 *   PHASE=before node scripts/check-brand-header-music-ui.mjs  # 改造前基线
 *   PHASE=after  node scripts/check-brand-header-music-ui.mjs  # 改造后断言
 *
 * 只读页面，所有业务接口在浏览器侧拦截，使用隔离 fixture；不登记真实访问、不签到。
 * 截图与 JSON 写入被 Git 忽略的 artifacts/brand-header-music/{before,after}/。
 */
import { chromium, expect } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import { readFileSync } from "node:fs";

const base = process.env.HOME_REVIEW_URL || "http://127.0.0.1:3000";
const phase = process.env.PHASE === "after" ? "after" : "before";
const output = `artifacts/brand-header-music/${phase}`;
const mediaStorage = JSON.parse(readFileSync(new URL("../data/media-storage.json", import.meta.url), "utf8"));
// 最后一条线路是站内自托管路径，避免验收时访问外部 OSS。
const localAudioRouteIndex = String(mediaStorage.deliveryBases.length);
await mkdir(output, { recursive: true });

const results = { phase, widths: {}, shared: {}, music: null, errors: [], hydration: [] };
const browser = await chromium.launch({ headless: true });

function track(page, label) {
  page.on("pageerror", (error) => results.errors.push(`[${label}] ${error.message}`));
  page.on("console", (message) => {
    if (message.type() !== "error") return;
    const text = message.text();
    if (/hydration|hydrated but|didn't match/i.test(text)) results.hydration.push(`[${label}] ${text}`);
  });
}

async function prepare(page) {
  // 音乐固定走本地最后一条线路，避免测试环境访问外部 OSS。
  await page.addInitScript((routeIndex) => {
    try {
      sessionStorage.setItem("niuren-music-audio-route", routeIndex);
      sessionStorage.setItem("niuren-home-login-prompt-dismissed", "1");
    } catch {}
  }, localAudioRouteIndex);
  await page.route("**/api/v1/visitors", (route) => route.fulfill({ json: { enabled: true, count: 1234 } }));
  await page.route("**/api/account/check-in", (route) => route.fulfill({
    json: { ok: true, checkin: { checkedInToday: false, totalDays: 7, lastCheckinDate: "2026-11-02" } },
  }));
  await page.route("**/api/account", (route) => route.fulfill({
    json: { enabled: true, user: { id: "a".repeat(64), name: "小牛测试账号", email: "ui@example.com", publicNumber: 2600100, avatarUrl: null } },
  }));
  await page.route("**/api/v1/comments", (route) => route.fulfill({ json: { enabled: true, comments: [] } }));
  await page.route("**/api/community/status", (route) => route.fulfill({ json: { enabled: true } }));
  await page.route("**/api/announcements/current", (route) => route.fulfill({ json: { announcement: null } }));
}

const readSnapshot = (page) => page.evaluate(() => {
  const styleOf = (node) => {
    if (!node) return null;
    const style = getComputedStyle(node);
    return {
      backgroundColor: style.backgroundColor,
      backgroundImage: style.backgroundImage,
      boxShadow: style.boxShadow,
      border: style.border,
      borderBottom: style.borderBottom,
      borderRadius: style.borderRadius,
      backdropFilter: style.backdropFilter,
      color: style.color,
      fontFamily: style.fontFamily,
      fontWeight: style.fontWeight,
      padding: style.padding,
    };
  };
  const rect = (selector) => {
    const element = document.querySelector(selector);
    if (!element) return null;
    const box = element.getBoundingClientRect();
    const style = styleOf(element);
    return {
      width: +box.width.toFixed(2),
      height: +box.height.toFixed(2),
      x: +box.x.toFixed(2),
      y: +box.y.toFixed(2),
      right: +box.right.toFixed(2),
      bottom: +box.bottom.toFixed(2),
      ...style,
    };
  };
  const header = document.querySelector(".site-header");
  const headerAfter = header ? getComputedStyle(header, "::after") : null;
  const launcher = document.querySelector(".music-launcher");
  return {
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
    overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    header: rect(".site-header"),
    headerInner: rect(".header-inner"),
    brand: rect(".brand"),
    visitor: rect(".header-community-status .visitor-banner"),
    checkin: rect(".home-checkin-pill"),
    nav: rect(".main-nav"),
    navItems: Array.from(document.querySelectorAll(".main-nav > .nav-bubble, .main-nav .nav-menu-button")).map((node) => {
      const box = node.getBoundingClientRect();
      return {
        label: node.textContent.trim().replace(/\s+/g, " "),
        width: +box.width.toFixed(2),
        height: +box.height.toFixed(2),
        x: +box.x.toFixed(2),
        right: +box.right.toFixed(2),
        top: +box.top.toFixed(2),
        current: node.getAttribute("aria-current") === "page" || node.classList.contains("is-current"),
      };
    }),
    account: rect(".nav-account-entry"),
    musicPlayer: (() => {
      const node = document.querySelector(".music-player");
      if (!node) return null;
      const style = getComputedStyle(node);
      const box = node.getBoundingClientRect();
      return { display: style.display, position: style.position, zIndex: style.zIndex, right: style.right, bottom: style.bottom, width: +box.width.toFixed(2), height: +box.height.toFixed(2), x: +box.x.toFixed(2), y: +box.y.toFixed(2) };
    })(),
    launcher: launcher ? {
      ...rect(".music-launcher"),
      discard: launcher.querySelector(".music-disc") ? {
        ...(() => {
          const node = launcher.querySelector(".music-disc");
          const box = node.getBoundingClientRect();
          const style = styleOf(node);
          return { width: +box.width.toFixed(2), height: +box.height.toFixed(2), ...style };
        })(),
      } : null,
    } : null,
    headerPseudoAfter: headerAfter ? {
      content: headerAfter.content,
      height: headerAfter.height,
      backgroundColor: headerAfter.backgroundColor,
      backgroundImage: headerAfter.backgroundImage,
      boxShadow: headerAfter.boxShadow,
      pointerEvents: headerAfter.pointerEvents,
      position: headerAfter.position,
      zIndex: headerAfter.zIndex,
    } : null,
    hasHomeScope: Boolean(document.querySelector("[data-niu-home]")),
    islandFonts: Array.from(document.fonts).map((face) => face.family).filter((family) => /Niu Island/.test(family)),
  };
});

async function shotLocator(page, name, locator, pad = 14) {
  const box = await locator.first().boundingBox();
  if (!box) return null;
  const viewport = page.viewportSize();
  const x = Math.max(0, box.x - pad);
  const y = Math.max(0, box.y - pad);
  await page.screenshot({
    path: `${output}/${name}.png`,
    clip: { x, y, width: Math.min(viewport.width - x, box.width + pad * 2), height: Math.min(viewport.height - y, box.height + pad * 2) },
    animations: "disabled",
  });
  return box;
}

async function clipShot(page, name, selector, pad = 14, options = {}) {
  const box = await page.locator(selector).first().boundingBox();
  if (!box) return null;
  const viewport = page.viewportSize();
  const x = Math.max(0, box.x - pad);
  const y = Math.max(0, box.y - pad);
  await page.screenshot({
    path: `${output}/${name}.png`,
    clip: { x, y, width: Math.min(viewport.width - x, box.width + pad * 2), height: Math.min(viewport.height - y, box.height + pad * 2) },
    animations: "disabled",
    ...options,
  });
  return box;
}

async function musicStates(page, width) {
  const launcher = page.locator(".music-launcher");
  if (!(await launcher.isVisible())) return { visible: false };
  const record = { visible: true };
  await shotLocator(page, `music-launcher-${width}`, launcher);
  record.launcher = await launcher.evaluate((node) => {
    const box = node.getBoundingClientRect();
    const style = getComputedStyle(node);
    return {
      width: +box.width.toFixed(2), height: +box.height.toFixed(2),
      backgroundImage: style.backgroundImage, boxShadow: style.boxShadow, border: style.border,
      borderRadius: style.borderRadius, color: style.color, transition: style.transition,
    };
  });
  if (width >= 768) {
    await launcher.hover();
    await page.waitForTimeout(260);
    await shotLocator(page, `music-hover-${width}`, launcher);
    record.hover = await launcher.evaluate((node) => ({
      transform: new DOMMatrix(getComputedStyle(node).transform).m42,
      boxShadow: getComputedStyle(node).boxShadow,
    }));
    await page.mouse.move(0, 0);
    // 键盘焦点：先程序聚焦，再用 Shift+Tab / Tab 走一次真实键盘路径，确认 focus-visible。
    await launcher.focus();
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Tab");
    await shotLocator(page, `music-focus-${width}`, launcher);
    record.focus = await launcher.evaluate((node) => ({
      active: node === document.activeElement,
      outline: getComputedStyle(node).outline,
      focusVisible: node.matches(":focus-visible"),
    }));
    // Shift+Tab 会让浏览器平滑滚动到上一个可聚焦元素；取消滚动动画并回到顶部，
    // 保证固定定位按钮的截图坐标稳定。
    await page.evaluate(() => {
      const html = document.documentElement;
      const previous = html.style.scrollBehavior;
      html.style.scrollBehavior = "auto";
      window.scrollTo(0, 0);
      html.style.scrollBehavior = previous;
    });
    await page.waitForFunction(() => window.scrollY === 0);
    await page.waitForTimeout(150);
    const box = await launcher.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(260);
    await shotLocator(page, `music-pressed-${width}`, launcher);
    record.pressed = await launcher.evaluate((node) => ({
      transform: new DOMMatrix(getComputedStyle(node).transform).m42,
      boxShadow: getComputedStyle(node).boxShadow,
    }));
    // 松开鼠标会触发 click 展开播放器。
    await page.mouse.up();
    await page.mouse.move(0, 0);
  }
  const panel = page.locator(".music-panel");
  if (!(await panel.isVisible().catch(() => false))) {
    await launcher.click();
  }
  // 展开播放器：默认进入网易云外链，再切回本站音频查看完整面板。
  await expect(panel).toBeVisible();
  await page.waitForTimeout(300);
  await clipShot(page, `music-panel-${width}`, ".music-panel", 12);
  record.panel = await panel.evaluate((node) => {
    const box = node.getBoundingClientRect();
    const style = getComputedStyle(node);
    return {
      width: +box.width.toFixed(2), height: +box.height.toFixed(2), x: +box.x.toFixed(2), y: +box.y.toFixed(2),
      backgroundImage: style.backgroundImage, boxShadow: style.boxShadow, border: style.border, borderRadius: style.borderRadius, color: style.color,
    };
  });
  const nativeButton = page.getByRole("button", { name: /本站音频/ });
  if (await nativeButton.count()) {
    await nativeButton.click();
    await page.waitForTimeout(250);
    await clipShot(page, `music-panel-native-${width}`, ".music-panel", 12);
    const playButton = page.locator(".music-play-button");
    await playButton.click();
    try {
      await expect(playButton).toHaveAttribute("aria-label", "暂停", { timeout: 20_000 });
      record.playback = "playing";
    } catch {
      record.playback = "did-not-start";
    }
    await page.waitForTimeout(400);
    await clipShot(page, `music-playing-${width}`, ".music-panel", 12);
    record.playing = await page.evaluate(() => ({
      playLabel: document.querySelector(".music-play-button")?.getAttribute("aria-label"),
      discPlaying: Boolean(document.querySelector(".music-disc.large.is-playing")),
      error: document.querySelector(".music-panel > p")?.textContent || null,
      track: document.querySelector(".music-now-playing strong")?.textContent || null,
    }));
    await page.locator(".music-play-button").click();
    await page.waitForTimeout(250);
    record.paused = await page.evaluate(() => ({
      playLabel: document.querySelector(".music-play-button")?.getAttribute("aria-label"),
      discPlaying: Boolean(document.querySelector(".music-disc.large.is-playing")),
    }));
    await page.locator(".music-next-button").click();
    await page.waitForTimeout(300);
    record.next = await page.evaluate(() => document.querySelector(".music-now-playing strong")?.textContent || null);
    await page.locator(".music-playlist-button").click();
    await page.waitForTimeout(250);
    await clipShot(page, `music-playlist-${width}`, ".music-panel", 12);
    record.playlist = await page.evaluate(() => ({
      items: document.querySelectorAll(".music-playlist li").length,
      expanded: document.querySelector(".music-playlist-button")?.getAttribute("aria-expanded"),
    }));
    await page.locator(".music-playlist-button").click();
    await page.locator(".music-play-button").focus();
    await page.screenshot({ path: `${output}/music-control-focus-${width}.png`, clip: await page.locator(".music-controls").boundingBox().then((box) => ({ x: box.x - 12, y: box.y - 12, width: box.width + 24, height: box.height + 24 })), animations: "disabled" });
  }
  await page.locator(".music-collapse").click();
  await page.waitForTimeout(250);
  record.collapsedAgain = await page.locator(".music-launcher").isVisible();
  return record;
}

for (const width of [1440, 1024, 768, 390, 320]) {
  const context = await browser.newContext({ viewport: { width, height: 1000 }, isMobile: width < 600, hasTouch: width < 600 });
  const page = await context.newPage();
  track(page, width);
  await prepare(page);
  await page.goto(`${base}/`, { waitUntil: "domcontentloaded", timeout: 180_000 });
  await page.locator(".home-checkin-pill").first().waitFor({ state: "visible", timeout: 180_000 });
  await page.waitForFunction(() => document.fonts.status === "loaded");
  await page.waitForTimeout(800);
  await page.addStyleTag({ content: "nextjs-portal{display:none!important}" });

  const snapshot = await readSnapshot(page);
  results.widths[width] = snapshot;
  await page.screenshot({ path: `${output}/header-${width}.png`, clip: { x: 0, y: 0, width, height: Math.ceil(snapshot.header.y + snapshot.header.height + 16) }, animations: "disabled" });
  const launcherBox = await clipShot(page, `music-corner-${width}`, ".music-player", 16);
  results.widths[width].musicCornerClip = launcherBox;

  // 下拉菜单：层级、位置、面板中心可点击、金色底边不拦截点击。
  const trigger = page.locator(".main-nav .nav-menu-button").first();
  await trigger.click();
  const panel = page.locator(".site-drawer-layer.is-visible .site-drawer").first();
  await expect(panel).toBeVisible();
  await page.waitForTimeout(250);
  const menu = await panel.evaluate((node) => {
    const box = node.getBoundingClientRect();
    const style = getComputedStyle(node);
    return {
      width: +box.width.toFixed(2), height: +box.height.toFixed(2), top: +box.top.toFixed(2), left: +box.left.toFixed(2), right: +box.right.toFixed(2), bottom: +box.bottom.toFixed(2),
      position: style.position, zIndex: style.zIndex, visibility: style.visibility, opacity: style.opacity, pointerEvents: style.pointerEvents,
      insidePanel: (() => {
        const probeX = Math.max(0, box.left + box.width / 2);
        const probeY = Math.max(0, Math.min(innerHeight - 1, box.top + 8));
        const hit = document.elementFromPoint(probeX, probeY);
        return Boolean(hit && node.contains(hit));
      })(),
    };
  });
  const headerBox = await page.locator(".site-header").boundingBox();
  const edgeHit = await page.evaluate(({ y }) => {
    // 取左侧 10% 处，避开居中偏右的下拉面板，单独确认 Header 底边本身仍可命中。
    const probe = document.elementFromPoint(Math.round(innerWidth * 0.1), y);
    return { tag: probe?.tagName || null, insideHeader: Boolean(probe?.closest(".site-header")), insidePanel: Boolean(probe?.closest(".site-drawer")) };
  }, { y: headerBox.y + headerBox.height - 1 });
  results.widths[width].menu = { ...menu, edgeHit, headerBottom: +(headerBox.y + headerBox.height).toFixed(2) };
  await page.screenshot({ path: `${output}/menu-${width}.png`, animations: "disabled" });
  await page.keyboard.press("Escape");
  await expect(page.locator(".site-drawer-layer.is-visible")).toHaveCount(0);
  results.widths[width].menu.closedOnEscape = true;
  results.widths[width].menu.focusReturned = await trigger.evaluate((node) => node === document.activeElement);

  if (width >= 768) {
    const music = await musicStates(page, width);
    results.widths[width].music = music;
    results.music = results.music || music;
  } else {
    results.widths[width].musicHidden = !(await page.locator(".music-player").isVisible());
  }

  results.widths[width].overflowAfter = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  await context.close();
}

// 共享 Header 的其他页面：不得带首页作用域，不得出现 Brand V1 材质与字体。
for (const [name, path] of [["account", "/account"], ["map", "/map"], ["ranking", "/ranking"]]) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  track(page, name);
  await prepare(page);
  await page.goto(`${base}${path}`, { waitUntil: "domcontentloaded", timeout: 180_000 });
  await page.waitForTimeout(1800);
  const data = await page.evaluate(() => {
    const read = (selector) => {
      const node = document.querySelector(selector);
      if (!node) return null;
      const style = getComputedStyle(node);
      const box = node.getBoundingClientRect();
      return { width: +box.width.toFixed(2), height: +box.height.toFixed(2), backgroundImage: style.backgroundImage, backgroundColor: style.backgroundColor, borderBottom: style.borderBottom, boxShadow: style.boxShadow, color: style.color, fontFamily: style.fontFamily };
    };
    return {
      hasHomeScope: Boolean(document.querySelector("[data-niu-home]")),
      hasBrandScope: Boolean(document.querySelector("[data-niu-brand]")),
      header: read(".site-header"),
      nav: read(".main-nav .nav-bubble"),
      launcher: read(".music-launcher"),
      islandFonts: Array.from(document.fonts).map((face) => face.family).filter((family) => /Niu Island/.test(family)),
      headerHeight: +document.querySelector(".site-header").getBoundingClientRect().height.toFixed(2),
    };
  });
  await page.screenshot({ path: `${output}/shared-${name}-1440.png`, clip: { x: 0, y: 0, width: 1440, height: 150 }, animations: "disabled" });
  results.shared[name] = data;
  await context.close();
}

results.hydration = [...new Set(results.hydration)];
results.errors = [...new Set(results.errors)];
await writeFile(`${output}/results.json`, JSON.stringify(results, null, 2));

const summarize = (entry) => ({
  headerHeight: entry.header?.height,
  headerInner: entry.headerInner && { width: entry.headerInner.width, height: entry.headerInner.height },
  headerBackground: entry.header?.backgroundImage,
  headerShadow: entry.header?.boxShadow,
  launcher: entry.launcher && { width: entry.launcher.width, height: entry.launcher.height, x: entry.launcher.x, y: entry.launcher.y },
  nav: entry.navItems?.map((item) => `${item.label}:${item.width}x${item.height}`),
  overflow: entry.overflow,
});
console.log(JSON.stringify({
  phase,
  widths: Object.fromEntries(Object.entries(results.widths).map(([width, entry]) => [width, { ...summarize(entry), menu: entry.menu ? { top: entry.menu.top, zIndex: entry.menu.zIndex, insidePanel: entry.menu.insidePanel, edgeHit: entry.menu.edgeHit } : null, overflowAfter: entry.overflowAfter }])),
  music: results.music,
  shared: results.shared,
  errors: results.errors,
  hydration: results.hydration,
}, null, 2));

if (phase === "after") {
  for (const [width, entry] of Object.entries(results.widths)) {
    expect(entry.hasHomeScope, `${width} home scope missing`).toBe(true);
    expect(entry.overflow, `${width} horizontal overflow`).toBe(false);
    expect(entry.overflowAfter, `${width} horizontal overflow after menu`).toBe(false);
    expect(entry.menu.insidePanel, `${width} dropdown panel not hit-testable`).toBe(true);
    expect(entry.menu.edgeHit.insideHeader, `${width} header bottom edge is not hit-testable`).toBe(true);
    expect(entry.menu.closedOnEscape, `${width} dropdown did not close`).toBe(true);
  }
  for (const [name, data] of Object.entries(results.shared)) {
    // 首页专属内容作用域不得扩散；共享 Brand V1 作用域与材质应覆盖共享 Header 页面。
    expect(data.hasHomeScope, `${name} leaked home scope`).toBe(false);
    expect(data.hasBrandScope, `${name} missing brand scope`).toBe(true);
    expect(data.header.backgroundImage, `${name} header material`).toContain("radial-gradient");
    expect(data.launcher.backgroundImage, `${name} music material`).toContain("linear-gradient");
    expect(data.nav.fontFamily, `${name} nav font`).toContain("Niu Island");
    expect(data.islandFonts.length, `${name} missing island font faces`).toBeGreaterThan(0);
  }
  expect(results.errors).toEqual([]);
  expect(results.hydration).toEqual([]);
}

await browser.close();
