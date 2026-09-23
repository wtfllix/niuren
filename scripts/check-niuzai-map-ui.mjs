import assert from "node:assert/strict";
import { chromium } from "@playwright/test";

const base = process.env.MAP_UI_URL ?? "http://127.0.0.1:3000";
const browser = await chromium.launch({ headless: true });

try {
  const desktop = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  await desktop.goto(`${base}/map`, { waitUntil: "networkidle" });
  assert.equal(await desktop.locator(".niuzai-province").count(), 34);
  assert.match(await desktop.locator(".niuzai-map-stats").innerText(), /8,216/);
  await desktop.locator('[data-code="510000"] path').hover();
  assert.match(await desktop.locator(".niuzai-tooltip-position").innerText(), /成都/);
  assert.match(await desktop.locator(".niuzai-tooltip-position").innerText(), /426/);
  await desktop.screenshot({ path: "/tmp/niuzai-map-desktop.png", fullPage: true });
  await desktop.locator('[data-code="510000"] path').click();
  await desktop.waitForURL(`${base}/map/sichuan`);
  assert.match(await desktop.locator("main").innerText(), /省内地图即将开放/);

  const mobile = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await mobile.goto(`${base}/map`, { waitUntil: "networkidle" });
  await mobile.locator('[data-code="510000"] path').click();
  assert.equal(new URL(mobile.url()).pathname, "/map");
  assert.match(await mobile.locator(".niuzai-mobile-card").innerText(), /成都/);
  await mobile.screenshot({ path: "/tmp/niuzai-map-mobile.png", fullPage: true });
  await mobile.locator(".niuzai-mobile-card a").click();
  await mobile.waitForURL(`${base}/map/sichuan`);
  console.log("Map UI passed: 34 province paths, desktop hover/click, mobile select/link, detail route.");
} finally {
  await browser.close();
}
