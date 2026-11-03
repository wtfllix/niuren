import { chromium, expect } from "@playwright/test";
import { mkdir } from "node:fs/promises";

const baseURL = process.env.CHECKIN_UI_URL || "http://localhost:3000";
const output = "/tmp/niuren-home-checkin-ui";
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ headless: true });

try {
  for (const viewport of [{ width: 1365, height: 900 }, { width: 390, height: 844 }, { width: 320, height: 640 }]) {
    const context = await browser.newContext({ viewport });
    const page = await context.newPage();
    const pageErrors = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));
    let releaseFirstGet;
    let gateOpen = false;
    const firstGet = new Promise((resolve) => { releaseFirstGet = () => { gateOpen = true; resolve(); }; });
    let postCount = 0;
    let checked = false;
    let failNextPost = true;

    await page.route("**/api/v1/visitors", (route) => route.fulfill({ json: { enabled: true, count: 479 } }));
    await page.route("**/api/account", (route) => route.fulfill({ json: { enabled: true, user: { id: "a".repeat(64), name: "小牛", email: "checkin@example.com", publicNumber: 2600100 } } }));
    await page.route("**/api/account/check-in", async (route) => {
      if (route.request().method() === "GET") {
        if (!gateOpen) await firstGet;
        try { await route.fulfill({ json: { ok: true, checkin: { checkedInToday: checked, totalDays: checked ? 1 : 0, lastCheckinDate: checked ? "2026-09-13" : null } } }); } catch { /* A Strict Mode request may have been aborted. */ }
        return;
      }
      postCount++;
      expect(route.request().postDataJSON()).toEqual({});
      if (failNextPost) {
        failNextPost = false;
        await route.fulfill({ status: 503, json: { error: "database unavailable" } });
        return;
      }
      checked = true;
      await route.fulfill({ json: { ok: true, newlyCheckedIn: true, checkin: { checkedInToday: true, totalDays: 1, lastCheckinDate: "2026-09-13" }, newHonors: [] } });
    });

    await page.goto(baseURL);
    const status = page.locator(".header-community-status");
    await expect(status.locator(".visitor-banner")).toContainText("479");
    await expect(status.locator(".home-checkin-pill.is-loading")).toBeVisible();
    await expect(status.getByRole("button", { name: "今日打卡" })).toHaveCount(0);
    releaseFirstGet();
    const button = status.getByRole("button", { name: "今日打卡" });
    await expect(button).toBeVisible();
    await page.screenshot({ path: `${output}/ready-${viewport.width}.png` });
    await button.click();
    await expect(status.getByRole("alert")).toHaveText("打卡失败，请稍后重试");
    expect(postCount).toBe(1);
    await expect(button).toBeEnabled();
    await button.click();
    await expect(status.getByRole("button", { name: "今日已打卡，累计 1 天" })).toHaveText("挤一挤 · 累计 1 天");
    await expect(status.getByRole("button", { name: "今日已打卡，累计 1 天" })).toBeDisabled();
    expect(postCount).toBe(2);

    const layout = await status.evaluate((node) => {
      const visitor = node.querySelector(".visitor-banner").getBoundingClientRect();
      const checkin = node.querySelector(".home-checkin-pill").getBoundingClientRect();
      return {
        visitorRight: visitor.right, visitorBottom: visitor.bottom, visitorHeight: visitor.height,
        checkinLeft: checkin.left, checkinTop: checkin.top, checkinHeight: checkin.height, checkinRight: checkin.right,
        documentWidth: document.documentElement.scrollWidth, viewportWidth: document.documentElement.clientWidth,
      };
    });
    // 320px 已签到文案较长时，状态行允许把签到按钮换到下一行，但不得重叠、越界或产生横向滚动。
    const sameRow = layout.checkinLeft > layout.visitorRight;
    const stacked = layout.checkinTop >= layout.visitorBottom - 0.5;
    expect(sameRow || stacked).toBe(true);
    if (sameRow) expect(Math.abs(layout.visitorHeight - layout.checkinHeight)).toBeLessThanOrEqual(2);
    expect(layout.checkinRight).toBeLessThanOrEqual(viewport.width);
    expect(layout.checkinLeft).toBeGreaterThanOrEqual(0);
    expect(layout.documentWidth).toBeLessThanOrEqual(layout.viewportWidth);
    expect(pageErrors).toEqual([]);
    await page.screenshot({ path: `${output}/checked-${viewport.width}.png` });

    await page.reload();
    await expect(status.getByRole("button", { name: "今日已打卡，累计 1 天" })).toBeDisabled();
    expect(postCount).toBe(2);
    await context.close();
  }

  const guestContext = await browser.newContext();
  await guestContext.addInitScript(() => sessionStorage.setItem("niuren-home-login-prompt-dismissed", "1"));
  const guestPage = await guestContext.newPage();
  await guestPage.route("**/api/account", (route) => route.fulfill({ json: { enabled: true, user: null } }));
  await guestPage.route("**/api/account/check-in", (route) => route.fulfill({ status: 401, json: { error: "请先登录。" } }));
  await guestPage.goto(baseURL);
  await guestPage.getByRole("button", { name: "今日打卡" }).click();
  await expect(guestPage.getByRole("dialog", { name: "邮箱登录" })).toBeVisible();
  await guestContext.close();
  console.log("Home check-in UI passed at desktop, mobile, and guest widths.");
} finally {
  await browser.close();
}
