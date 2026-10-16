import { chromium, expect } from "@playwright/test";
import { mkdir } from "node:fs/promises";

const baseURL = process.env.POINTS_UI_URL || "http://127.0.0.1:40577";
const output = "/tmp/niuren-interaction-points-ui";
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ headless: true });
try {
  for (const width of [1365, 390]) {
    const context = await browser.newContext({ viewport: { width, height: 900 } });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.addInitScript(() => sessionStorage.setItem("niuren-home-login-prompt-dismissed", "1"));
    let checked = false, ratingWrites = 0, commentWrites = 0, noteWrites = 0, showNotice = false, acknowledged = false;
    const noticeId = "12345678-1234-4234-8234-123456789012";
    const summary = { personId: "fixture", count: 1, average: 3, distribution: [0,0,1,0,0], viewerScore: 3 };
    await page.route("**/api/**", async route => {
      const path = new URL(route.request().url()).pathname;
      const write = route.request().method() !== "GET";
      if (path === "/api/account/point-notifications") {
        if (write) {
          expect(route.request().postDataJSON()).toEqual({ id: noticeId });
          expect(await page.locator(".point-feedback").isVisible()).toBe(true);
          acknowledged = true;
          return route.fulfill({ json: { ok: true } });
        }
        return route.fulfill({ json: { notifications: showNotice && !acknowledged ? [{ id: noticeId, amount: 80 }] : [] } });
      }
      if (path === "/api/account/check-in") {
        if (write) checked = true;
        return route.fulfill({ json: { ok: true, newlyCheckedIn: write,
          checkin: { checkedInToday: checked, totalDays: checked ? 1 : 0, lastCheckinDate: checked ? "2026-10-16" : null },
          ...(write ? { reward: { awardedPoints: 10, rewardId: "checkin-fixture", availablePoints: 10 } } : {}) } });
      }
      if (/\/events\/[^/]+\/rating$/.test(path)) {
        if (write) ratingWrites++;
        return route.fulfill({ json: { enabled: true, rating: summary,
          ...(write ? { reward: { awardedPoints: ratingWrites === 1 ? 20 : 0, rewardId: ratingWrites === 1 ? "rating-fixture" : null } } : {}) } });
      }
      if (/\/events\/[^/]+\/comments$/.test(path)) {
        if (write) {
          commentWrites++;
          return route.fulfill({ status: 201, json: { enabled: true, pending: true, message: "留言已提交，审核通过后会显示在这里。",
            reward: { awardedPoints: commentWrites === 1 ? 20 : 0, rewardId: commentWrites === 1 ? "comment-fixture" : null } } });
        }
        return route.fulfill({ json: { enabled: true, comments: [], count: 0, nextCursor: null, hasMore: false } });
      }
      if (path === "/api/v1/visitors") return route.fulfill({ json: { enabled: true, count: 479 } });
      if (path === "/api/v1/notes") {
        if (!write) return route.fulfill({ json: { enabled: true, notes: [], count: 0, nextCursor: null, hasMore: false } });
        noteWrites++;
        return route.fulfill({ status: 201, json: { enabled: true, pending: true, message: "便利贴已提交，审核通过后会显示在这里。",
          reward: { awardedPoints: noteWrites === 1 ? 20 : 0, rewardId: noteWrites === 1 ? "note-fixture" : null } } });
      }
      if (path === "/api/account") return route.fulfill({ json: { enabled: true, user: null } });
      return route.fulfill({ json: { enabled: false, announcement: null } });
    });

    await page.goto(baseURL);
    await page.getByRole("button", { name: "今日打卡", exact: true }).click();
    await expect(page.locator(".point-feedback")).toContainText("+10 积分");
    await expect(page.locator(".point-feedback")).toHaveAttribute("data-phase", "hold");
    await page.screenshot({ path: `${output}/checkin-${width}.png` });
    await expect(page.locator(".point-feedback")).toHaveCount(0);
    await page.locator(".timeline-node .polaroid").first().click();
    const modal = page.locator(".event-modal");
    await expect(modal).toBeVisible();
    // Reading existing scores never displays reward feedback.
    await expect(page.locator(".point-feedback")).toHaveCount(0);
    await modal.getByRole("button", { name: "1 星", exact: true }).click();
    await expect(page.locator(".point-feedback")).toContainText("评分成功， +20 积分");
    await expect(page.locator(".point-feedback")).toHaveCount(0);
    await modal.getByRole("button", { name: "5 星", exact: true }).click();
    await expect(modal.locator(".rating-widget")).toHaveAttribute("aria-busy", "false");
    await expect(page.locator(".point-feedback")).toHaveCount(0);
    await modal.locator("textarea").fill("一条有效活动留言");
    await modal.getByRole("button", { name: "提交留言", exact: true }).click();
    await expect(page.locator(".point-feedback")).toContainText("留言提交成功， +20 积分");
    await expect(modal.locator(".person-comment-message")).toContainText("审核通过");
    await expect(page.locator(".point-feedback")).toHaveCount(0);
    await modal.locator("textarea").fill("追加一条不同观点的留言");
    await modal.getByRole("button", { name: "提交留言", exact: true }).click();
    await expect(modal.locator("textarea")).toHaveValue("");
    await expect(page.locator(".point-feedback")).toHaveCount(0);
    await modal.getByRole("button", { name: "关闭弹窗", exact: true }).click();
    await page.goto(baseURL + "/say");
    await expect(page.locator(".point-feedback")).toHaveCount(0);
    if (width > 800) await page.getByRole("button", { name: "打开新建便利贴" }).click();
    await page.getByLabel("你的昵称").fill("测试牛友");
    await page.getByLabel("写给牛人的话").fill("我的第一张有效便利贴");
    await page.getByRole("button", { name: "贴到墙上", exact: true }).click();
    await expect(page.locator(".point-feedback")).toContainText("便利贴提交成功， +20 积分");
    await expect(page.locator(".point-feedback")).toHaveAttribute("data-phase", "hold");
    await page.screenshot({ path: `${output}/note-${width}.png` });
    await expect(page.locator(".point-feedback")).toHaveCount(0);
    await page.getByLabel("你的昵称").fill("测试牛友");
    await page.getByLabel("写给牛人的话").fill("追加的便利贴不会重复加分");
    await page.getByRole("button", { name: "贴到墙上", exact: true }).click();
    await expect(page.getByLabel("写给牛人的话")).toHaveValue("");
    await expect(page.locator(".point-feedback")).toHaveCount(0);
    await page.goto(baseURL);
    showNotice = true;
    await page.reload();
    await expect(page.locator(".point-feedback")).toContainText("历史互动积分已补发，共 +80 积分");
    await expect.poll(() => acknowledged).toBe(true);
    await expect(page.locator(".point-feedback")).toHaveAttribute("data-phase", "hold");
    await page.screenshot({ path: `${output}/backfill-${width}.png` });
    await page.reload();
    await expect(page.locator(".home-checkin-pill.is-complete")).toBeVisible();
    await expect(page.locator(".point-feedback")).toHaveCount(0);
    expect(errors).toEqual([]);
    await context.close();
  }
  console.log("Interaction points UI passed: desktop/mobile check-in, rating/comment/note awards, repeat suppression, read-only loading, and backfill read acknowledgement. All API responses were fixtures; no points were issued.");
} finally { await browser.close(); }
