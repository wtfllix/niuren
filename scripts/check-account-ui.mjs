import { chromium, expect } from "@playwright/test";
import { mkdir } from "node:fs/promises";

const baseURL = process.env.ACCOUNT_UI_URL || "http://localhost:3000";
const output = "/tmp/niuren-account-ui";
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ headless: true });
try {
  for (const viewport of [{ width: 1365, height: 900 }, { width: 390, height: 844 }, { width: 320, height: 640 }]) {
    const context = await browser.newContext({ viewport });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    let loggedIn = false;
    let merged = false;
    let deleted = false;
    let numberAcknowledged = false;
    const pending = [{ id: "a".repeat(64), createdAt: "2026-09-06T09:00:00Z", counts: { notes: 2, personRatings: 1, danmuFavorites: 3 } }];
    await page.route("**/api/account**", async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (request.method() === "POST") {
        const body = request.postDataJSON();
        if (body.action === "merge") merged = true;
        if (body.action === "delete-content") deleted = true;
        if (body.action === "acknowledge-number") numberAcknowledged = true;
        await route.fulfill({ json: { ok: true } });
      } else if (url.searchParams.has("section")) {
        await route.fulfill({ json: { items: deleted ? [] : [{ id: "1", nickname: "旧昵称", content: "历史便利贴内容保持原样。", createdAt: "2026-09-06T09:00:00Z", status: "pending" }], hasMore: false } });
      } else {
        await route.fulfill({ json: { enabled: true, user: loggedIn ? { id: "b".repeat(64), email: "a.long.email.address.for.mobile.check@example.com", publicNumber: 2600100 } : null, revealNumber: loggedIn && !numberAcknowledged, pending: merged ? [] : pending } });
      }
    });
    await page.route("**/api/auth/**", async (route) => {
      if (route.request().url().includes("sign-in/email-otp")) loggedIn = true;
      await route.fulfill({ json: { ok: true } });
    });
    await page.goto(baseURL);
    await expect(page.getByRole("dialog", { name: "邮箱登录" })).toBeVisible();
    await expect(page.getByText("欢迎来到三千牛棚", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "继续游客浏览" }).click();
    await page.reload();
    await expect(page.getByRole("dialog", { name: "邮箱登录" })).toHaveCount(0);
    await page.goto(`${baseURL}/account`);
    await page.getByRole("button", { name: "邮箱登录", exact: true }).last().click();
    await expect(page.getByRole("dialog")).toBeVisible();
    const centered = await page.getByRole("dialog").boundingBox();
    expect(Math.abs(centered.x + centered.width / 2 - viewport.width / 2)).toBeLessThan(2);
    await expect(page.getByRole("button", { name: "继续游客浏览" })).toBeVisible();
    await page.getByRole("button", { name: "继续游客浏览" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.getByRole("button", { name: "邮箱登录", exact: true }).last().click();
    await page.getByLabel("邮箱", { exact: true }).fill("test@example.com");
    await page.getByRole("button", { name: "发送验证码", exact: true }).click();
    await expect(page.getByRole("button", { name: /秒后重新发送/ })).toBeDisabled();
    await page.screenshot({ path: `${output}/login-${viewport.width}.png`, fullPage: true });
    await page.getByLabel("六位验证码", { exact: true }).fill("123456");
    await page.getByRole("button", { name: "验证并登录" }).click();
    await expect(page.getByRole("heading", { name: "保存游客记录" })).toBeVisible();
    await expect(page.getByRole("button", { name: "稍后处理" })).toBeVisible();
    await page.screenshot({ path: `${output}/import-${viewport.width}.png`, fullPage: true });
    if (viewport.width === 1365) {
      await page.getByRole("button", { name: "稍后处理" }).click();
    } else {
      await page.getByRole("button", { name: "保存到账号" }).click();
    }
    await expect(page.getByRole("heading", { name: "欢迎加入牛棚" })).toBeVisible();
    await expect(page.getByText("2600100", { exact: true })).toBeVisible();
    await page.waitForTimeout(700);
    await page.screenshot({ path: `${output}/number-reveal-${viewport.width}.png`, fullPage: true });
    await page.getByRole("button", { name: "收下通行证" }).click();
    await expect(page.getByRole("heading", { name: "我的互动" })).toBeVisible();
    await expect(page.getByText(/NIU ID 2600100/)).toBeVisible();
    if (viewport.width === 1365) await expect(page.getByText("待保存的游客记录", { exact: true })).toBeVisible();
    else await expect(page.getByText("待保存的游客记录", { exact: true })).toHaveCount(0);
    await expect(page.getByText("历史便利贴内容保持原样。", { exact: true })).toBeVisible();
    await page.screenshot({ path: `${output}/account-${viewport.width}.png`, fullPage: true });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    page.once("dialog", (dialog) => dialog.accept());
    await page.getByRole("button", { name: "删除这条内容" }).click();
    await expect(page.getByText("暂无记录", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: /账号与安全/ }).click();
    await expect(page.getByRole("heading", { name: "账号与安全" })).toBeVisible();
    await page.getByRole("button", { name: "注销账号", exact: true }).click();
    await expect(page.getByRole("heading", { name: "永久注销账号" })).toBeVisible();
    await page.screenshot({ path: `${output}/delete-${viewport.width}.png`, fullPage: true });
    const bounds = await page.getByRole("dialog").boundingBox();
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(viewport.width);
    expect(errors).toEqual([]);
    await context.close();
  }
  console.log(`Account UI checks passed at desktop, 390px and 320px. Screenshots: ${output}`);
} finally { await browser.close(); }
