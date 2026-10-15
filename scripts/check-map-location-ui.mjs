import { mkdir } from "node:fs/promises";
import { chromium, expect } from "@playwright/test";

// Browser tests use deterministic API fixtures; server/database behavior is
// covered separately by the PostgreSQL account integration suite.
const baseURL = process.env.MAP_UI_URL ?? "http://127.0.0.1:4182";
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const userTemplate = { id: "map-ui-user", name: "牛崽", email: "map-ui@example.test", publicNumber: 2600100, locationProvince: null, locationCity: null };
let user = null;
let revealNumber = false;
let announcement = null;
let profileGate = null;
let saveGate = null;
let savedBody = null;
let saveFails = false;
let statsFail = false;
let statsRequests = 0;
const json = (route, body, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
const errors = [];
const page = await context.newPage();
page.setDefaultTimeout(15000);
page.on("pageerror", (error) => errors.push(error.message));

await context.route("**/api/account", async (route) => {
  if (profileGate) await profileGate;
  if (route.request().method() === "POST") revealNumber = false;
  await json(route, { enabled: true, user, revealNumber, pending: [] });
});
await context.route("**/api/announcements/current", (route) => json(route, { announcement }));
await context.route("**/api/announcements/*/acknowledge", (route) => { announcement = null; return json(route, { acknowledged: true }); });
await context.route("**/api/auth/email-otp/send-verification-otp", (route) => json(route, { success: true }));
await context.route("**/api/auth/sign-in/email-otp", (route) => {
  user = { ...userTemplate, id: "login-map-user" }; revealNumber = true;
  announcement = { id: "notice-login", title: "登录后的公告", content: "测试正文", version: 1, requireAcknowledgement: true };
  return json(route, { success: true });
});
await context.route("**/api/v1/map/stats", (route) => {
  statsRequests++;
  return statsFail ? json(route, { error: "统计失败" }, 503) : json(route, { provinceStats: [{ province: "台湾省", count: 12 }, { province: "香港特别行政区", count: 8 }, { province: "澳门特别行政区", count: 4 }], cityStats: [{ province: "台湾省", city: "台北市", count: 3 }], overseasCount: 15 });
});
await context.route("**/api/v1/profile/location", async (route) => {
  if (saveGate) await saveGate;
  if (saveFails) return json(route, { error: "保存失败，请稍后重试。" }, 503);
  savedBody = route.request().postDataJSON();
  const position = { province: savedBody.province, city: savedBody.province === "海外" ? null : savedBody.city };
  user = { ...user, locationProvince: position.province, locationCity: position.city };
  return json(route, position);
});

const locationDialog = page.getByRole("dialog", { name: "🐮 点亮你的牛崽坐标" });
const provinceSelect = () => locationDialog.getByRole("combobox", { name: "选择省份" });
const citySelect = () => locationDialog.getByRole("combobox", { name: "选择城市" });
async function visit() { await page.goto(`${baseURL}/map`, { waitUntil: "domcontentloaded", timeout: 60000 }); }
async function oneModal() { await expect(page.locator("dialog[open]")).toHaveCount(1); }
async function fit(viewport) {
  await page.setViewportSize(viewport);
  await locationDialog.getByRole("button", { name: "关闭", exact: true }).scrollIntoViewIfNeeded();
  const box = await locationDialog.boundingBox();
  if (!box || box.x < 0 || box.y < 0 || box.x + box.width > viewport.width || box.y + box.height > viewport.height) throw new Error(`Modal overflow at ${viewport.width}x${viewport.height}`);
  if (Math.abs(box.x + box.width / 2 - viewport.width / 2) > 2 || Math.abs(box.y + box.height / 2 - viewport.height / 2) > 2) throw new Error("Modal is not centered");
  const action = locationDialog.getByRole("button", { name: "点亮地图", exact: true });
  await action.scrollIntoViewIfNeeded();
  const actionBox = await action.boundingBox();
  if (!actionBox || actionBox.height < 44 || actionBox.y < 0 || actionBox.y + actionBox.height > viewport.height) throw new Error("Submit button is not reachable");
}

try {
  await visit();
  await expect(page.getByText("登录后可以点亮你的牛崽坐标")).toBeVisible();
  await expect(locationDialog).toHaveCount(0);

  // The whole national extent must survive rendering, including the southern
  // islands and the small Taiwan island polygons, at desktop and mobile sizes.
  await expect(page.locator(".niuzai-province")).toHaveCount(34);
  await expect(page.locator(".niuzai-china-svg")).toHaveAttribute("viewBox", "0 0 1000 870");
  for (const code of ["710000", "810000", "820000"]) await expect(page.locator(`[data-code="${code}"] .niuzai-province-fill`)).toBeVisible();
  for (const name of ["钓鱼岛", "赤尾屿", "南海诸岛"]) await expect(page.locator(".niuzai-island-labels").getByText(name, { exact: true })).toBeVisible();
  await expect(page.locator(".niuzai-maritime-segments")).toBeVisible();
  const extent = await page.locator('[data-code="460000"] path').evaluate((path) => {
    const bounds = path.getBBox();
    const canvas = path.ownerSVGElement.viewBox.baseVal;
    return { bottom: bounds.y + bounds.height, canvasBottom: canvas.y + canvas.height };
  });
  expect(extent.bottom).toBeGreaterThan(810);
  expect(extent.bottom).toBeLessThan(extent.canvasBottom);
  await page.evaluate(() => document.fonts.ready);
  await mkdir("artifacts/map-location", { recursive: true });
  await page.locator(".niuzai-map-board").screenshot({ path: "artifacts/map-location/complete-map-desktop.png" });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator(".niuzai-map-board").evaluate((board) => { board.scrollLeft = board.scrollWidth; });
  await page.locator(".niuzai-map-board").screenshot({ path: "artifacts/map-location/complete-map-mobile.png" });
  await page.setViewportSize({ width: 1440, height: 900 });

  user = { ...userTemplate };
  await visit();
  await expect(locationDialog).toBeVisible(); await oneModal();
  await expect(locationDialog.getByRole("button", { name: "点亮地图", exact: true })).toBeDisabled();
  for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }, { width: 320, height: 480 }, { width: 844, height: 390 }]) await fit(viewport);
  await page.setViewportSize({ width: 390, height: 844 });
  await mkdir("artifacts/map-location", { recursive: true });
  await page.screenshot({ path: "artifacts/map-location/mobile.png" });
  await provinceSelect().selectOption("广东省");
  await expect(citySelect().locator('option[value="深圳市"]')).toHaveCount(1);
  await citySelect().selectOption("深圳市");
  await expect(locationDialog.getByRole("button", { name: "点亮深圳", exact: true })).toBeEnabled();
  await provinceSelect().selectOption("上海市");
  await expect(citySelect()).toHaveValue("");
  await citySelect().selectOption("上海市");
  await expect(locationDialog.getByRole("button", { name: "点亮上海", exact: true })).toBeEnabled();
  for (const [province, label] of [["香港特别行政区", "点亮香港"], ["澳门特别行政区", "点亮澳门"], ["海外", "点亮海外"]]) {
    await provinceSelect().selectOption(province); await expect(citySelect()).toHaveCount(0);
    await expect(locationDialog.getByRole("button", { name: label, exact: true })).toBeEnabled();
    if (province !== "海外") {
      await locationDialog.getByRole("button", { name: label, exact: true }).click();
      await expect(locationDialog).toHaveCount(0);
      expect(savedBody).toEqual({ province, city: province.startsWith("香港") ? "香港" : "澳门" });
      await page.getByRole("button", { name: "修改", exact: true }).click();
      await expect(locationDialog).toBeVisible();
    }
  }
  await provinceSelect().selectOption("台湾省"); await citySelect().selectOption("台北市");
  saveFails = true;
  await locationDialog.getByRole("button", { name: "点亮台北", exact: true }).click();
  await expect(locationDialog.getByRole("alert")).toHaveText("保存失败，请稍后重试。");
  await expect(locationDialog).toBeVisible();
  saveFails = false; statsFail = true;
  let releaseSave;
  saveGate = new Promise((resolve) => { releaseSave = resolve; });
  await locationDialog.getByRole("button", { name: "点亮台北", exact: true }).click();
  await expect(locationDialog.getByRole("button", { name: "正在点亮…" })).toBeDisabled();
  releaseSave(); saveGate = null;
  await expect(locationDialog).toHaveCount(0);
  expect(savedBody).toEqual({ province: "台湾省", city: "台北市" });
  await expect(page.getByText("我的位置：台湾省 · 台北市")).toBeVisible();
  await expect(page.getByText("🐮 台北已被你点亮！")).toBeVisible();
  await expect(page.getByText("地区统计暂时不可用，请稍后重试。")).toBeVisible();
  const previousRequests = statsRequests;
  statsFail = false; await page.getByRole("button", { name: "重试统计" }).click();
  await expect.poll(() => statsRequests).toBeGreaterThan(previousRequests);
  await expect(page.getByText("地区统计暂时不可用，请稍后重试。")).toHaveCount(0);
  await visit(); await expect(page.getByText("我的位置：台湾省 · 台北市")).toBeVisible(); await expect(locationDialog).toHaveCount(0);
  await page.getByRole("button", { name: "修改", exact: true }).click();
  await expect(provinceSelect()).toHaveValue("台湾省"); await expect(citySelect()).toHaveValue("台北市");
  await provinceSelect().selectOption("海外"); await expect(citySelect()).toHaveCount(0);
  await locationDialog.getByRole("button", { name: "点亮海外", exact: true }).click();
  await expect(locationDialog).toHaveCount(0);
  expect(savedBody).toEqual({ province: "海外", city: null });
  await expect(page.getByText("我的位置：海外", { exact: true })).toBeVisible();
  await expect(page.getByText("🐮 海外牛崽 +1！")).toBeVisible();

  user = { ...userTemplate, id: "dismiss-map-user" };
  await visit(); await expect(locationDialog).toBeVisible();
  await locationDialog.getByRole("button", { name: "暂不填写" }).click();
  await visit(); await expect(page.getByText("我的位置：未填写")).toBeVisible(); await expect(locationDialog).toHaveCount(0);
  await page.getByRole("button", { name: "填写位置" }).click(); await expect(locationDialog).toBeVisible();
  await page.keyboard.press("Escape"); await expect(locationDialog).toHaveCount(0);

  user = { ...userTemplate, id: "priority-map-user" };
  announcement = { id: "notice", title: "普通公告", content: "测试正文", version: 1, requireAcknowledgement: true };
  let releaseProfile;
  profileGate = new Promise((resolve) => { releaseProfile = resolve; });
  await visit(); await expect(page.getByText("正在读取我的资料…")).toBeVisible();
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  releaseProfile(); profileGate = null;
  await expect(locationDialog).toBeVisible(); await expect(page.locator("dialog.announcement-dialog")).toHaveCount(0); await oneModal();
  await locationDialog.getByRole("button", { name: "暂不填写" }).click();
  await expect(page.locator("dialog.announcement-dialog")).toBeVisible(); await oneModal();
  await page.keyboard.press("Escape"); await expect(page.locator("dialog.announcement-dialog")).toBeVisible();
  await page.getByRole("button", { name: "我知道了" }).click(); await expect(page.locator("dialog[open]")).toHaveCount(0);

  // Finish the real login UI with mocked OTP APIs. Welcome/reveal stays ahead
  // of location, and returning to /map queues location before the announcement.
  user = null; announcement = null;
  await page.setViewportSize({ width: 1440, height: 900 }); await visit();
  await page.getByRole("button", { name: "邮箱登录", exact: true }).first().click();
  await page.getByRole("textbox", { name: "邮箱", exact: true }).fill("login-map@example.test");
  await page.getByRole("button", { name: "发送验证码", exact: true }).click();
  await page.getByRole("textbox", { name: "六位验证码" }).fill("123456");
  await page.getByRole("button", { name: "验证并登录" }).click();
  await expect(page.getByRole("dialog", { name: "欢迎加入牛棚" })).toBeVisible(); await oneModal();
  await expect(locationDialog).toHaveCount(0);
  await page.getByRole("button", { name: "收下通行证" }).click();
  await expect(locationDialog).toBeVisible(); await expect(page).toHaveURL(`${baseURL}/map`); await oneModal();
  await locationDialog.getByRole("button", { name: "暂不填写" }).click();
  await expect(page.getByRole("dialog", { name: "登录后的公告" })).toBeVisible(); await oneModal();
  await page.getByRole("button", { name: "我知道了" }).click();
  expect(errors).toEqual([]);
  console.log("Map 位置 UI 通过：游客/未填写/已填写、省市联动、港澳台/海外、保存/修改/错误/统计重试、session 暂不填写、登录 > 位置 > 公告，以及桌面/移动/横屏视口。");
} finally {
  await browser.close();
}
