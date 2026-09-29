import { randomUUID } from "node:crypto";
import { copyFile, mkdir, rm } from "node:fs/promises";
import { chromium } from "@playwright/test";
import pg from "pg";

process.loadEnvFile(".env.local");
const databaseUrl = new URL(process.env.DATABASE_URL ?? "");
if (databaseUrl.hostname !== "127.0.0.1" || databaseUrl.port !== "55432" || databaseUrl.pathname !== "/niuren") {
  throw new Error("公告 UI 检查只允许连接 127.0.0.1:55432/niuren 本地数据库。");
}
const otp = process.env.AUTH_DEV_OTP;
if (!/^\d{6}$/.test(otp ?? "")) throw new Error("请在本地开发环境配置六位 AUTH_DEV_OTP。");

const client = new pg.Client({ connectionString: databaseUrl.href });
const browser = await chromium.launch({ headless: true });
const email = `announcement-ui-${randomUUID()}@example.test`;
const announcementId = randomUUID();
let connected = false;
const temporaryImageDirectory = "public/images/announcements";
const wideImage = `${temporaryImageDirectory}/ui-check-wide.webp`;
const tallImage = `${temporaryImageDirectory}/ui-check-tall.png`;

async function assertCentered(page, viewport, expectImage) {
  await page.setViewportSize(viewport);
  const dialog = page.locator("dialog.announcement-dialog");
  const button = dialog.getByRole("button", { name: "我知道了" });
  for (const position of [0, 0.5, 1]) {
    await page.evaluate((ratio) => window.scrollTo(0, (document.documentElement.scrollHeight - innerHeight) * ratio), position);
    const dialogBox = await dialog.boundingBox();
    const buttonBox = await button.boundingBox();
    if (!dialogBox || !buttonBox) throw new Error("announcement dialog is not measurable");
    const centerX = dialogBox.x + dialogBox.width / 2;
    const centerY = dialogBox.y + dialogBox.height / 2;
    if (Math.abs(centerX - viewport.width / 2) > 2 || Math.abs(centerY - viewport.height / 2) > 2) {
      throw new Error(`announcement is not centered at ${viewport.width}x${viewport.height}, scroll ${position}`);
    }
    if (dialogBox.x < 0 || dialogBox.y < 0 || dialogBox.x + dialogBox.width > viewport.width || dialogBox.y + dialogBox.height > viewport.height || buttonBox.y + buttonBox.height > viewport.height || buttonBox.height < 44) {
      throw new Error(`announcement dialog overflow at ${viewport.width}x${viewport.height}`);
    }
  }
  if (await page.evaluate(() => document.body.style.overflow) !== "hidden") throw new Error("body scroll is not locked");
  const image = dialog.locator(".announcement-dialog-media img");
  if (expectImage) {
    await image.waitFor({ state: "visible" });
    const imageMetrics = await image.evaluate((element) => ({ width: element.clientWidth, height: element.clientHeight, naturalWidth: element.naturalWidth, naturalHeight: element.naturalHeight, maxHeight: Math.min(innerHeight * 0.42, 420) }));
    const renderedRatio = imageMetrics.width / imageMetrics.height;
    const naturalRatio = imageMetrics.naturalWidth / imageMetrics.naturalHeight;
    if (!imageMetrics.naturalWidth || Math.abs(renderedRatio - naturalRatio) > 0.03 || imageMetrics.height > imageMetrics.maxHeight + 2) throw new Error("announcement image is distorted or exceeds its height limit");
  } else if (await image.count()) {
    throw new Error("image-free announcement reserved a media area");
  }
}

try {
  await client.connect();
  connected = true;
  await mkdir(temporaryImageDirectory, { recursive: true });
  await copyFile("public/images/shanghai-2026/hero.webp", wideImage);
  await copyFile("public/images/shanghai-2026/playoff-share-template-clean.png", tallImage);
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.goto("http://localhost:3000", { waitUntil: "domcontentloaded" });
  await page.evaluate(async ({ email, otp }) => {
    const send = await fetch("/api/auth/email-otp/send-verification-otp", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, type: "sign-in" }) });
    if (!send.ok) throw new Error(`send OTP failed: ${send.status}`);
    const signIn = await fetch("/api/auth/sign-in/email-otp", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, otp }) });
    if (!signIn.ok) throw new Error(`sign in failed: ${signIn.status}`);
  }, { email, otp });
  await client.query("INSERT INTO announcements(id,title,content,version,is_active) VALUES($1,$2,$3,1,TRUE)", [announcementId, "无图公告检查", "第一行公告内容。\n第二行用于验证自然换行与正文滚动区域。"]);

  const scenarios = [
    { version: 1, title: "无图公告检查", content: "第一行公告内容。\n第二行用于验证自然换行与正文滚动区域。", imageUrl: null, imageAlt: null },
    { version: 2, title: "横图公告检查", content: "图片应完整显示并保持 16:9 左右的原始比例。", imageUrl: "/images/announcements/ui-check-wide.webp", imageAlt: "上海冠军赛横版活动图" },
    { version: 3, title: "竖图公告检查", content: "竖图高度应受限制，确认按钮不能离开当前视口。", imageUrl: "/images/announcements/ui-check-tall.png", imageAlt: "上海冠军赛竖版海报" },
    { version: 4, title: "长正文公告检查", content: Array.from({ length: 30 }, (_, index) => `第 ${index + 1} 行用于验证长正文滚动区域和确认按钮可访问性。`).join("\n"), imageUrl: null, imageAlt: null },
  ];
  const viewports = [{ width: 1440, height: 900 }, { width: 390, height: 844 }, { width: 320, height: 640 }];
  for (const scenario of scenarios) {
    await client.query("UPDATE announcements SET title=$2,content=$3,image_url=$4,image_alt=$5,version=$6,updated_at=NOW() WHERE id=$1", [announcementId, scenario.title, scenario.content, scenario.imageUrl, scenario.imageAlt, scenario.version]);
    await page.reload({ waitUntil: "domcontentloaded" });
    const dialog = page.locator("dialog.announcement-dialog");
    await dialog.waitFor({ state: "visible" });
    await page.keyboard.press("Escape");
    if (!await dialog.isVisible()) throw new Error("mandatory announcement closed on Escape");
    for (const viewport of viewports) await assertCentered(page, viewport, Boolean(scenario.imageUrl));
    await dialog.getByRole("button", { name: "我知道了" }).click();
    await dialog.waitFor({ state: "detached" });
  }
  await page.reload({ waitUntil: "domcontentloaded" });
  if (await page.locator("dialog.announcement-dialog").count()) throw new Error("acknowledged current version appeared again");
  console.log("公告 UI 检查通过：无图、横图、竖图、长正文、强制确认、版本重现，以及 1440x900、390x844、320x640 三种视口居中。");
} finally {
  await browser.close();
  await rm(wideImage, { force: true }).catch(() => {});
  await rm(tallImage, { force: true }).catch(() => {});
  await rm(temporaryImageDirectory, { recursive: false }).catch(() => {});
  if (connected) {
    await client.query("DELETE FROM announcements WHERE id=$1", [announcementId]).catch(() => {});
    await client.query("DELETE FROM auth_users WHERE email=$1", [email]).catch(() => {});
    await client.end();
  }
}
