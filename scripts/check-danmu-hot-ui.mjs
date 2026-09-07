import { chromium, expect } from "@playwright/test";
import { mkdir } from "node:fs/promises";

const baseURL = process.env.DANMU_UI_URL || "http://localhost:3000";
const output = "/tmp/niuren-danmu-hot-ui";
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ headless: true });
try {
  for (const viewport of [{ width: 1365, height: 900 }, { width: 390, height: 844 }, { width: 320, height: 640 }]) {
    const context = await browser.newContext({ viewport });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const stored = new Map();
    let itemStatus = "pending";
    let windowCase = "success";
    let windowStored = false;
    const windowRequests = [];
    const requests = [];
    await page.route("**/api/manage/danmu-hot**", async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      const date = url.searchParams.get("date");
      requests.push({ method: request.method(), date });
      if (url.searchParams.get("source") === "windows") {
        const slot = url.searchParams.get("window");
        if (request.method() === "POST") {
          windowRequests.push({ slot, batch: url.searchParams.get("batch") });
          await new Promise((resolve) => setTimeout(resolve, 700));
          if (windowCase === "failure") await route.fulfill({ status: 503, json: { error: "分时统计读取失败。" } });
          else if (windowCase === "rate-limit") await route.fulfill({ status: 429, headers: { "Retry-After": "30" }, contentType: "text/html", body: "Rate limited" });
          else {
            windowStored = true;
            await route.fulfill({ json: { ok: true, imported: 1, completed: windowCase === "gap" ? 2 : 3, skipped: windowCase === "gap" ? 1 : 0, total: 3 } });
          }
        } else {
          const secondPage = Number(url.searchParams.get("offset")) > 0;
          const item = { id: (secondPage ? "b" : "a").repeat(64), content: secondPage ? "第二页分时弹幕" : "短时爆发弹幕", status: "pending", totalMessageCount: 39, dayMessageCount: 39, dayCountExact: false, peakMessageCount: 23, peakWindowIndex: 1, firstSeenDate: date, lastSeenDate: date, activeSessionCount: 0, likeCount: 0, favoriteCount: 0, variants: [] };
          await route.fulfill({ json: { items: windowStored ? [item] : [], hasMore: windowStored && !secondPage, preview: false } });
        }
        return;
      }
      if (request.method() === "POST") {
        stored.set(date, true);
        await route.fulfill({ json: { ok: true, imported: 1 } });
      } else if (request.method() === "PATCH") {
        itemStatus = request.postDataJSON().status;
        await route.fulfill({ json: { ok: true } });
      } else {
        const item = { id: "a".repeat(64), content: "当天精选弹幕", status: itemStatus, totalMessageCount: 12345, dayMessageCount: date === "2026-09-01" ? 12 : 87, firstSeenDate: "2026-09-01", lastSeenDate: "2026-09-02", activeSessionCount: 2, likeCount: 0, favoriteCount: 0, variants: [{ id: "a".repeat(64), content: "当天精选弹幕" }] };
        await route.fulfill({ json: { items: stored.has(date) && url.searchParams.get("status") === itemStatus ? [item] : [], preview: false } });
      }
    });
    await page.goto(`${baseURL}/manage/danmu-hot`);
    const date = page.getByLabel("日期（北京时间）");
    const query = page.getByRole("button", { name: "查询当天弹幕" });
    await expect(query).toBeEnabled();
    await date.fill("2026-09-01");
    await expect(query).toBeEnabled();
    await query.click();
    await expect(page.getByText("12 次当天发送")).toBeVisible();
    await date.fill("2026-09-02");
    await expect(query).toBeEnabled();
    await query.click();
    await expect(page.getByText("87 次当天发送")).toBeVisible();
    expect(requests.filter((request) => request.method === "POST").map((request) => request.date)).toEqual(["2026-09-01", "2026-09-02"]);
    await page.screenshot({ path: `${output}/daily-${viewport.width}.png`, fullPage: true });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.getByRole("button", { name: "收录", exact: true }).click();
    await expect(page.getByText("已收录到公开热榜。")).toBeVisible();
    await page.getByRole("button", { name: "已收录", exact: true }).click();
    await expect(page.getByText("87 次当天发送")).toBeVisible();
    await date.fill("2026-09-01");
    await expect(page.getByText("12 次当天发送")).toBeVisible();
    await page.getByRole("button", { name: "分时热门", exact: true }).click();
    const windowQuery = page.getByRole("button", { name: "查询分时热门" });
    await expect(windowQuery).toBeEnabled();
    await windowQuery.click();
    await expect(page.getByRole("progressbar")).toBeVisible();
    await expect(date).toBeDisabled();
    await expect(page.getByText(/分时查询完成，已保存 3 个时段/)).toBeVisible({ timeout: 15000 });
    expect(windowRequests).toEqual([{ slot: null, batch: "1" }]);
    await expect(page.getByRole("button", { name: "停止查询" })).toHaveCount(0);
    await expect(page.getByText("至少 39 次当天发送")).toBeVisible();
    await expect(page.getByText("已记录最热十分钟 23 次 · 00:10 - 00:20")).toBeVisible();
    await page.screenshot({ path: `${output}/windows-${viewport.width}.png`, fullPage: true });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.getByRole("button", { name: "下一页", exact: true }).click();
    await expect(page.getByRole("textbox", { name: "公开展示文案" })).toHaveValue("第二页分时弹幕");
    await page.getByRole("button", { name: "上一页", exact: true }).click();
    await expect(page.getByRole("textbox", { name: "公开展示文案" })).toHaveValue("短时爆发弹幕");
    windowCase = "gap";
    await windowQuery.click();
    await expect(page.getByText(/已保存 2 个时段，1 个时段因采集缺口或原始数据不可用未更新/)).toBeVisible({ timeout: 15000 });
    await expect(page.getByRole("textbox", { name: "公开展示文案" })).toHaveValue("短时爆发弹幕");
    windowCase = "failure";
    await windowQuery.click();
    await expect(page.getByText(/分时统计读取失败/)).toBeVisible();
    await expect(page.getByRole("textbox", { name: "公开展示文案" })).toHaveValue("短时爆发弹幕");
    windowCase = "rate-limit";
    const beforeLimit = windowRequests.length;
    await windowQuery.click();
    await expect(page.getByText(/请求过于频繁，请 30 秒后重试/)).toBeVisible({ timeout: 15000 });
    expect(windowRequests.length).toBe(beforeLimit + 1);
    await expect(windowQuery).toBeEnabled();
    expect(errors).toEqual([]);
    await context.close();
  }
  console.log(`Daily curation checks passed at 1365px, 390px and 320px. Screenshots: ${output}`);
} finally { await browser.close(); }
