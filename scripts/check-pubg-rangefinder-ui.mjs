import { chromium, expect } from "@playwright/test";
import { mkdir } from "node:fs/promises";

const baseURL = process.env.PUBG_UI_URL || "http://127.0.0.1:4186";
const origin = new URL(baseURL).origin;
const output = "/tmp/niuren-pubg-rangefinder-ui";
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ headless: true });
const errors = [];
const externalRequests = [];

// English route keys stay the contract; the UI shows these Chinese names.
const maps = [
  ["erangel", "艾伦格"],
  ["miramar", "米拉玛"],
  ["taego", "泰戈"],
  ["sanhok", "萨诺"],
  ["vikendi", "维寒迪"],
  ["deston", "帝斯顿"],
  ["rondo", "荣都"],
];

const pageMetrics = (page) => page.evaluate(() => ({
  scrollWidth: document.documentElement.scrollWidth,
  scrollHeight: document.documentElement.scrollHeight,
  innerWidth: window.innerWidth,
  innerHeight: window.innerHeight,
}));

const canvasFits = (page) => page.evaluate(() => {
  const canvas = document.querySelector("canvas");
  const container = document.querySelector(".map__canvas");
  return canvas.width === container.clientWidth && canvas.height === container.clientHeight;
});

try {
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
  page.setDefaultTimeout(15000);
  await page.goto(`${baseURL}/pubg`, { waitUntil: "domcontentloaded" });
  const entry = page.getByRole("link", { name: "迫击炮测距（新标签页打开）" });
  await expect(entry).toHaveAttribute("href", "/pubg/rangefinder");
  await expect(entry).toHaveAttribute("target", "_blank");

  // The tool must work with all third-party network requests blocked.
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (["http:", "https:"].includes(url.protocol) && url.origin !== origin) {
      externalRequests.push(url.href);
      return route.abort();
    }
    return route.continue();
  });
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    // Vue catches event-handler errors and reports them through the console.
    if (message.type() === "error" && message.location().url.includes("/pubg/rangefinder/")) {
      errors.push(message.text());
    }
  });
  page.on("response", (response) => {
    if (response.url().includes("/pubg/rangefinder/") && response.status() >= 400) {
      errors.push(`${response.status()} ${response.url()}`);
    }
  });
  await page.addInitScript(() => {
    window.__rangefinderNumbers = [];
    window.__rangefinderCspErrors = [];
    const fillText = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function (text, ...args) {
      window.__rangefinderNumbers.push(String(text));
      return fillText.call(this, text, ...args);
    };
    document.addEventListener("securitypolicyviolation", (event) => {
      window.__rangefinderCspErrors.push(`${event.violatedDirective}: ${event.blockedURI}`);
    });
  });
  const response = await page.goto(`${baseURL}/pubg/rangefinder`, { waitUntil: "domcontentloaded" });
  expect(page.url()).toContain("/pubg/rangefinder/index.html");
  expect(response.headers()["content-security-policy"]).toContain("default-src 'self'");
  await expect(page).toHaveTitle("PUBG 迫击炮测距｜牛棚");

  // Home page: all seven maps on the first screen, single row, no scrollbars.
  await expect(page.locator(".main_cards .card")).toHaveCount(7);
  await expect(page.locator(".main_cards .card__name")).toHaveText(maps.map(([, name]) => name));
  await expect(page.locator(".navbar__btn .navbar_text")).toHaveText(maps.map(([, name]) => name));
  const home = await pageMetrics(page);
  expect(home.scrollHeight).toBeLessThanOrEqual(home.innerHeight + 1);
  expect(home.scrollWidth).toBeLessThanOrEqual(home.innerWidth + 1);
  const homeBoxes = await page.locator(".main_cards .card").evaluateAll((els) => els.map((el) => {
    const rect = el.getBoundingClientRect();
    return { row: Math.round(rect.y), bottom: Math.round(rect.bottom), width: Math.round(rect.width) };
  }));
  expect(new Set(homeBoxes.map((box) => box.row)).size).toBe(1);
  expect(homeBoxes.every((box) => box.bottom <= 768)).toBe(true);
  expect(homeBoxes.every((box) => box.width >= 120)).toBe(true);
  await page.screenshot({ path: `${output}/home-desktop.png` });

  // Short tablet/laptop screens must expose complete cards rather than crop them.
  await page.setViewportSize({ width: 1024, height: 600 });
  const firstCard = page.locator(".main_cards .card").first();
  const lastCard = page.locator(".main_cards .card").last();
  await firstCard.scrollIntoViewIfNeeded();
  const cardFits = (card) => card.evaluate((element) => {
    const box = element.getBoundingClientRect();
    const pane = document.querySelector(".main").getBoundingClientRect();
    return box.top >= pane.top - 1 && box.bottom <= pane.bottom + 1;
  });
  expect(await cardFits(firstCard)).toBe(true);
  await lastCard.scrollIntoViewIfNeeded();
  expect(await cardFits(lastCard)).toBe(true);
  await page.screenshot({ path: `${output}/home-short.png` });
  await page.setViewportSize({ width: 1366, height: 768 });

  // First visit on a map: the guide opens once and can be dismissed for good.
  await page.locator(".main_cards .card").nth(2).click();
  await page.waitForFunction(() => location.hash.includes("taego"));
  await expect(page.locator(".map__loader")).toHaveCount(0);
  await expect(page.locator(".map-help")).toBeVisible();
  await expect(page.locator(".map-help__title")).toHaveText("测距工具使用方法");
  await expect(page.locator(".map-help__list li")).toHaveCount(5);
  // The tool measures planar distance only; that must stay stated in the UI.
  await expect(page.locator(".map-help__note")).toContainText("水平距离");
  await expect(page.locator(".map-help__note")).toContainText("高度差修正");
  await expect(page.locator(".map-note")).toContainText("水平距离");
  await page.screenshot({ path: `${output}/map-help.png` });
  await page.getByRole("button", { name: "知道了" }).click();
  await expect(page.locator(".map-help")).toHaveCount(0);
  await expect(page.locator(".map-help-toggle")).toBeVisible();
  // The declaration must survive dismissing the guide.
  await expect(page.locator(".map-note")).toBeVisible();

  const mapChecks = [];
  for (const [map, displayName] of maps) {
    await page.locator(".navbar__btn").filter({ hasText: displayName }).first().click();
    await expect(page.locator(".map__loader")).toHaveCount(0);
    await expect(page.locator("canvas")).toBeVisible();
    const canvas = page.locator("canvas");
    await canvas.click({ position: { x: 600, y: 400 }, button: "right" });
    await canvas.click({ position: { x: 700, y: 400 }, button: "right" });
    // Upstream default zoom is 0.4 for Sanhok, 0.3 for the 8 km maps.
    const expectedDistance = (100 / (map === "sanhok" ? 0.4 : 0.3) * 1000 / 1024).toFixed(0);
    await expect.poll(() => page.evaluate(() => window.__rangefinderNumbers.at(-1))).toBe(expectedDistance);
    // Markers live in map coordinates, so zooming must not move the number.
    await page.getByRole("button", { name: "放大地图" }).click();
    expect(await page.evaluate(() => window.__rangefinderNumbers.at(-1))).toBe(expectedDistance);
    await page.getByRole("button", { name: "缩小地图" }).click();
    mapChecks.push({ map, displayName, distance: expectedDistance });
    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(page.locator(".map__loader")).toHaveCount(0);
    expect(page.url()).toContain(`#/${map}`);
    // The guide is tool-wide: it must not reopen on any other map.
    await expect(page.locator(".map-help")).toHaveCount(0);
    await expect(page.locator(".map-help-toggle")).toBeVisible();
    errors.push(...await page.evaluate(() => window.__rangefinderCspErrors));
  }
  await page.screenshot({ path: `${output}/desktop.png` });

  // The guide stays reachable after the read flag is stored.
  await page.locator(".map-help-toggle").click();
  await expect(page.locator(".map-help")).toBeVisible();
  await page.getByRole("button", { name: "知道了" }).click();

  // Resize without reloading: both the bitmap and existing measurements survive.
  await page.locator("canvas").click({ position: { x: 600, y: 400 }, button: "right" });
  await page.locator("canvas").click({ position: { x: 700, y: 400 }, button: "right" });
  const distanceBeforeResize = await page.evaluate(() => window.__rangefinderNumbers.at(-1));
  expect(distanceBeforeResize).toBe("326");
  await page.setViewportSize({ width: 1800, height: 1000 });
  await expect.poll(() => canvasFits(page)).toBe(true);
  expect(await page.evaluate(() => window.__rangefinderNumbers.at(-1))).toBe(distanceBeforeResize);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(() => canvasFits(page)).toBe(true);
  expect(await page.evaluate(() => window.__rangefinderNumbers.at(-1))).toBe(distanceBeforeResize);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.screenshot({ path: `${output}/mobile.png` });

  await page.goto(`${baseURL}/pubg/rangefinder/`, { waitUntil: "domcontentloaded" });
  await expect(page.locator(".main_cards .card")).toHaveCount(7);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.screenshot({ path: `${output}/home-mobile.png`, fullPage: true });

  // Hold a map request: disabled buttons and wheel/right-click guards must prevent
  // drawing incomplete images, changing the initial zoom or adding a stray point.
  let releaseMap;
  const pendingMap = new Promise((resolve) => { releaseMap = resolve; });
  const delayedMap = "**/*Taego_Main_High_Res*.webp";
  await page.route(delayedMap, async (route) => {
    await pendingMap;
    await route.continue();
  });
  try {
    await page.goto(`${baseURL}/pubg/rangefinder/index.html#/taego`, { waitUntil: "domcontentloaded" });
    await expect(page.locator(".map__loader")).toBeVisible();
    const zoomIn = page.getByRole("button", { name: "放大地图" });
    await expect(zoomIn).toBeDisabled();
    await expect(page.getByRole("button", { name: "缩小地图" })).toBeDisabled();
    await zoomIn.dispatchEvent("click");
    await page.locator("canvas").dispatchEvent("wheel", { deltaY: -100 });
    await page.locator("canvas").dispatchEvent("pointerdown", { button: 2, clientX: 100, clientY: 200 });
    await page.setViewportSize({ width: 1366, height: 768 });
    releaseMap();
    await expect(page.locator(".map__loader")).toHaveCount(0);
    await expect(zoomIn).toBeEnabled();
    await expect.poll(() => canvasFits(page)).toBe(true);
    await page.locator("canvas").click({ position: { x: 600, y: 400 }, button: "right" });
    await page.locator("canvas").click({ position: { x: 700, y: 400 }, button: "right" });
    await expect.poll(() => page.evaluate(() => window.__rangefinderNumbers.at(-1))).toBe("326");
  } finally {
    releaseMap();
    await page.unroute(delayedMap);
  }

  expect(await page.evaluate(() => window.__rangefinderCspErrors)).toEqual([]);
  expect(errors).toEqual([]);
  expect(externalRequests).toEqual([]);
  console.log(JSON.stringify({ maps: mapChecks, resizePreservesDistance: true,
    shortViewportCards: "fully reachable", loadingGuards: true,
    thirdPartyRequests: 0, errors, screenshots: output }, null, 2));
} finally {
  await browser.close();
}
