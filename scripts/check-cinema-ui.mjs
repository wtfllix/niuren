#!/usr/bin/env node
/**
 * Targeted Playwright acceptance & visual verification for Niu Cinema V1.
 * Spins up an isolated EmbeddedPostgres database, temporary CINEMA_COVER_DIR,
 * and a dedicated Next.js dev server on a dynamic localhost port.
 */
import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import EmbeddedPostgres from "embedded-postgres";
import pg from "pg";
import sharp from "sharp";
import { chromium } from "@playwright/test";

const ROOT = resolve(import.meta.dirname, "..");
const ARTIFACT_DIR = join(ROOT, "artifacts", "cinema-v1");

async function freePort() {
  const srv = createServer();
  await new Promise((res, rej) => {
    srv.once("error", rej);
    srv.listen(0, "127.0.0.1", res);
  });
  const { port } = srv.address();
  await new Promise((res) => srv.close(res));
  return port;
}

async function waitForHttp(url, timeoutMs = 45_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url, { redirect: "manual" });
      if (res.status < 500) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 350));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

async function makeCover(coverDir, width, height, bg, label) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
    <defs>
      <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="${bg}"/>
        <stop offset="100%" stop-color="#3c4f33"/>
      </linearGradient>
    </defs>
    <rect width="100%" height="100%" fill="url(#g)"/>
    <circle cx="${Math.round(width * 0.8)}" cy="${Math.round(height * 0.2)}" r="${Math.round(width * 0.22)}" fill="rgba(247,214,142,0.28)"/>
    <text x="50%" y="54%" dominant-baseline="middle" text-anchor="middle" fill="#fff8eb" font-family="sans-serif" font-size="${Math.round(width * 0.1)}" font-weight="700">${label}</text>
  </svg>`;
  const buf = await sharp(Buffer.from(svg)).webp({ quality: 88 }).toBuffer();
  const filename = `${createHash("sha256").update(buf).digest("hex")}.webp`;
  await mkdir(coverDir, { recursive: true });
  await writeFile(join(coverDir, filename), buf);
  return `/api/cinema-covers/${filename}`;
}

async function seedIsolatedData(client, coverDir) {
  const g1Cover = await makeCover(coverDir, 360, 480, "#506844", "PUBG");
  const g2Cover = await makeCover(coverDir, 360, 480, "#8a5a1f", "HORROR");
  const g3Cover = await makeCover(coverDir, 360, 480, "#4c6c70", "CO-OP");
  const c1Cover = await makeCover(coverDir, 640, 360, "#5a744b", "CLIP 01");
  const c2Cover = await makeCover(coverDir, 640, 360, "#b98333", "CLIP 02");
  const c3Cover = await makeCover(coverDir, 640, 360, "#43573a", "CLIP 03");

  const g1 = randomUUID();
  const g2 = randomUUID();
  const g3 = randomUUID();
  const gEmpty = randomUUID();
  const gHidden = randomUUID();

  await client.query(
    `INSERT INTO cinema_games (id, name, slug, cover_url, description, sort_order, is_visible) VALUES
      ($1, '绝地求生', 'pubg', $6, '艾伦格、泰戈与沙漠的经典吃鸡直播切片。', 1, TRUE),
      ($2, '恐怖游戏之夜', 'horror-night', $7, '深夜联机探险与爆笑惊吓现场录像。', 2, TRUE),
      ($3, '双人成行联机', 'it-takes-two', $8, '合作闯关、拌嘴与剧情体验全记录。', 3, TRUE),
      ($4, '待录入空游戏', 'empty-game', NULL, '前台不应显示', 4, TRUE),
      ($5, '已隐藏游戏', 'hidden-game', NULL, '前台不应显示', 5, FALSE)`,
    [g1, g2, g3, gEmpty, gHidden, g1Cover, g2Cover, g3Cover],
  );

  // Seed 26 published clips for PUBG to verify 24/page pagination + recent 8 cap
  const baseTime = Date.UTC(2026, 10, 1, 12, 0, 0);
  for (let i = 1; i <= 26; i += 1) {
    const suffix = String(i).padStart(2, "0");
    const pub = new Date(baseTime + i * 3600_000).toISOString();
    const cover = i % 3 === 0 ? null : (i % 2 === 0 ? c1Cover : c2Cover);
    await client.query(
      `INSERT INTO cinema_clips (
         id, game_id, title, platform, external_id, part, source_url,
         cover_url, author, duration_seconds, live_date, source_published_at,
         published_at, description, status
       ) VALUES ($1,$2,$3,'bilibili',$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,'published')`,
      [
        randomUUID(),
        g1,
        i === 26 ? "艾伦格决赛圈极限拉枪与爆笑语音" : `绝地求生直播切片第 ${suffix} 场`,
        `BV1aa411c7${suffix}`,
        i === 25 ? 2 : 1,
        i === 25
          ? `https://www.bilibili.com/video/BV1aa411c7${suffix}/?p=2`
          : `https://www.bilibili.com/video/BV1aa411c7${suffix}/`,
        cover,
        "牛棚切片组",
        180 + i * 15,
        `2026-10-${String(((i - 1) % 28) + 1).padStart(2, "0")}`,
        pub,
        pub,
        "隔离测试数据",
      ],
    );
  }

  // Seed clips for game 2 and game 3
  await client.query(
    `INSERT INTO cinema_clips (
       id, game_id, title, platform, external_id, part, source_url,
       cover_url, author, duration_seconds, live_date, source_published_at,
       published_at, status
     ) VALUES
       ($1, $5, '深夜联机恐怖医院全程高能互动', 'bilibili', 'BV1bb411c701', 1, 'https://www.bilibili.com/video/BV1bb411c701/', $8, '小牛档案馆', 945, '2026-11-02', '2026-11-03T10:00:00Z', '2026-11-05T12:00:00Z', 'published'),
       ($2, $6, '合作解谜翻车笑到失声名场面', 'bilibili', 'BV1bb411c702', 1, 'https://www.bilibili.com/video/BV1bb411c702/', $9, '牛棚记录员', 612, '2026-11-03', '2026-11-04T10:00:00Z', '2026-11-05T13:00:00Z', 'published'),
       ($3, $7, '隐藏游戏切片不可泄露', 'bilibili', 'BV1bb411c703', 1, 'https://www.bilibili.com/video/BV1bb411c703/', NULL, '隐藏UP', 300, NULL, NULL, '2026-11-05T14:00:00Z', 'published'),
       ($4, $5, '草稿切片不可泄露', 'bilibili', 'BV1bb411c704', 1, 'https://www.bilibili.com/video/BV1bb411c704/', NULL, '草稿UP', 200, NULL, NULL, NULL, 'draft')`,
    [randomUUID(), randomUUID(), randomUUID(), randomUUID(), g2, g3, gHidden, c3Cover, c1Cover],
  );
}

function assert(cond, msg) {
  if (!cond) throw new Error(`Assertion failed: ${msg}`);
}

async function checkNoHorizontalOverflow(page, label) {
  const { scrollWidth, innerWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  assert(scrollWidth <= innerWidth + 1, `${label}: horizontal overflow (${scrollWidth} > ${innerWidth})`);
}

async function main() {
  const workDir = await mkdtemp(join(tmpdir(), "niuren-cinema-ui-"));
  const coverDir = join(workDir, "covers");
  const dbPort = await freePort();
  const webPort = await freePort();
  const baseUrl = `http://127.0.0.1:${webPort}`;

  let postgres;
  let client;
  let webProc;
  let browser;

  try {
    await mkdir(ARTIFACT_DIR, { recursive: true });

    postgres = new EmbeddedPostgres({
      databaseDir: join(workDir, "db"),
      port: dbPort,
      user: "postgres",
      password: "cinema-ui-test-only",
      persistent: false,
      onLog: () => {},
      onError: () => {},
    });
    await postgres.initialise();
    await postgres.start();

    client = new pg.Client({
      host: "127.0.0.1",
      port: dbPort,
      user: "postgres",
      password: "cinema-ui-test-only",
      database: "postgres",
    });
    await client.connect();
    await client.query(await readFile(join(ROOT, "deploy/postgres/044-cinema.sql"), "utf8"));
    await client.query(await readFile(join(ROOT, "deploy/postgres/046-cinema-submissions.sql"), "utf8"));
    await seedIsolatedData(client, coverDir);

    webProc = spawn(
      process.platform === "win32" ? "npx.cmd" : "npx",
      ["next", "dev", "--webpack", "--hostname", "127.0.0.1", "--port", String(webPort)],
      {
        cwd: ROOT,
        env: {
          ...process.env,
          DATABASE_URL: `postgresql://postgres:cinema-ui-test-only@127.0.0.1:${dbPort}/postgres`,
          DATABASE_SSL: "false",
          CINEMA_COVER_DIR: coverDir,
          NEXT_PUBLIC_SITE_URL: baseUrl,
          ALLOW_MISSING_AUDIO_FILES: "true",
          NEXT_TELEMETRY_DISABLED: "1",
          RATINGS_ENABLED: "false",
          VISITOR_COUNTER_ENABLED: "false",
          AUTH_ENABLED: "false",
        },
        stdio: ["ignore", "pipe", "pipe"],
      },
    );

    await waitForHttp(`${baseUrl}/cinema`);

    browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();

    // 1. PC Home page with lightweight cinema strip
    await page.goto(`${baseUrl}/`, { waitUntil: "load" });
    const homeStrip = page.locator('a[href="/cinema"][data-traveler-occlude-target]').first();
    await homeStrip.waitFor({ state: "visible" });
    await checkNoHorizontalOverflow(page, "PC Home 1440");
    await page.screenshot({ path: join(ARTIFACT_DIR, "01-pc-home-cinema-strip.png"), fullPage: false });

    // 2. PC Cinema home
    await page.goto(`${baseUrl}/cinema`, { waitUntil: "load" });
    await page.getByRole("heading", { name: "牛棚放映厅" }).waitFor({ state: "visible" });
    const gameCards = page.locator(".cinema-game-card");
    assert((await gameCards.count()) === 3, `Expected 3 visible non-empty games, got ${await gameCards.count()}`);
    const recentCards = page.locator(".cinema-clip-card");
    assert((await recentCards.count()) === 8, `Expected 8 recent clips, got ${await recentCards.count()}`);
    const bodyText = await page.locator("main").innerText();
    assert(!bodyText.includes("待录入空游戏"), "Empty game leaked on /cinema");
    assert(!bodyText.includes("已隐藏游戏"), "Hidden game leaked on /cinema");
    assert(!bodyText.includes("草稿切片不可泄露"), "Draft clip leaked on /cinema");
    assert(!bodyText.includes("隐藏游戏切片不可泄露"), "Hidden game clip leaked on /cinema");

    // Verify external link attributes
    const firstClipAttrs = await recentCards.first().evaluate((el) => ({
      href: el.getAttribute("href"),
      target: el.getAttribute("target"),
      rel: el.getAttribute("rel"),
    }));
    assert(firstClipAttrs.href?.startsWith("https://www.bilibili.com/video/BV"), "Invalid external clip href");
    assert(firstClipAttrs.target === "_blank", "Clip card must open in new tab");
    assert(firstClipAttrs.rel?.includes("noopener") && firstClipAttrs.rel?.includes("noreferrer"), "Clip card missing rel=noopener noreferrer");

    await checkNoHorizontalOverflow(page, "PC Cinema Home 1440");
    await page.screenshot({ path: join(ARTIFACT_DIR, "02-pc-cinema-home.png"), fullPage: true });

    // Public user submission: only game name and video link.
    await page.getByRole("button", { name: "投稿切片" }).click();
    await page.getByLabel("游戏名").fill("PUBG");
    await page.getByLabel("视频链接").fill("BV1cc411c7mE");
    await page.getByRole("button", { name: "投到放映厅" }).click();
    await page.getByText("投稿已提交，管理员核对并收录后会出现在放映厅。").waitFor();
    await page.keyboard.press("Escape");

    // Verify 404 on empty game & hidden game detail routes
    const emptyRes = await page.request.get(`${baseUrl}/cinema/game/empty-game`);
    assert(emptyRes.status() === 404, `Empty game detail should be 404, got ${emptyRes.status()}`);
    const hiddenRes = await page.request.get(`${baseUrl}/cinema/game/hidden-game`);
    assert(hiddenRes.status() === 404, `Hidden game detail should be 404, got ${hiddenRes.status()}`);

    // 3. PC Cinema game detail + pagination (24 per page) + search + sort
    await page.goto(`${baseUrl}/cinema/game/pubg`, { waitUntil: "domcontentloaded" });
    await page.getByRole("heading", { name: "绝地求生", exact: true }).waitFor({ state: "visible" });
    assert((await page.locator(".cinema-clip-card").count()) === 24, "Expected 24 clips on page 1");
    await checkNoHorizontalOverflow(page, "PC Cinema Game Detail 1440");
    await page.screenshot({ path: join(ARTIFACT_DIR, "03-pc-cinema-game-detail.png"), fullPage: false });

    // Check page 2
    await page.getByRole("link", { name: "下一页" }).click();
    await page.waitForURL(/page=2/);
    assert((await page.locator(".cinema-clip-card").count()) === 2, "Expected 2 clips on page 2");

    // 4 & 5. PC Manage Cinema (form & list)
    await page.goto(`${baseUrl}/manage/cinema`, { waitUntil: "domcontentloaded" });
    await page.getByRole("heading", { name: "牛棚放映厅管理" }).waitFor({ state: "visible" });
    await page.locator(".cinema-admin-table tbody tr").first().waitFor({ state: "visible" });
    await page.screenshot({ path: join(ARTIFACT_DIR, "05-pc-manage-cinema-form.png"), fullPage: false });

    await page.getByRole("tab", { name: /用户投稿/ }).click();
    const submissionRow = page.locator(".cinema-admin-table tbody tr").filter({ hasText: "PUBG" });
    await submissionRow.getByRole("button", { name: "带入录入" }).waitFor();
    await page.screenshot({ path: join(ARTIFACT_DIR, "09-pc-manage-cinema-submissions.png"), fullPage: false });
    await page.getByRole("tab", { name: /切片管理/ }).click();
    await page.locator(".cinema-admin-panel").first().waitFor({ state: "visible" });

    // Scroll to table for list screenshot
    await page.locator(".cinema-admin-table").scrollIntoViewIfNeeded();
    await page.screenshot({ path: join(ARTIFACT_DIR, "04-pc-manage-cinema-list.png"), fullPage: false });

    // Manual clip entry test in admin (without relying on external Bilibili network)
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.getByPlaceholder(/支持 https:\/\/www\.bilibili\.com/).fill("BV1zz411c799");
    await page.getByPlaceholder("请填写直播切片标题").fill("手动录入验收测试切片");
    await page.getByPlaceholder("选填，可自动解析或手动输入").fill("手动测试UP");
    await page.getByPlaceholder("例如 12:34 或 1:05:20，可留空").fill("08:15");
    await page.getByRole("button", { name: "直接发布" }).click();
    await page.getByText("已发布").first().waitFor({ state: "visible" });

    // Responsive checks across 1024, 768, 390, 375, 320
    for (const width of [1024, 768, 390, 375, 320]) {
      await page.setViewportSize({ width, height: 844 });
      await page.goto(`${baseUrl}/cinema`, { waitUntil: "load" });
      await checkNoHorizontalOverflow(page, `Cinema Home ${width}`);
      if (width === 390) {
        await page.screenshot({ path: join(ARTIFACT_DIR, "06-mobile-cinema-home.png"), fullPage: true });
      }
      await page.goto(`${baseUrl}/cinema/game/pubg`, { waitUntil: "load" });
      await checkNoHorizontalOverflow(page, `Cinema Game Detail ${width}`);
      if (width === 390) {
        await page.screenshot({ path: join(ARTIFACT_DIR, "07-mobile-cinema-game-detail.png"), fullPage: false });
      }
    }

    // 8. Mobile global SiteDrawer showing Niu Cinema link highlighted
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${baseUrl}/cinema/game/pubg`, { waitUntil: "load" });
    const menuBtn = page.getByRole("button", { name: "打开牛棚导航" });
    await menuBtn.waitFor({ state: "visible" });
    // Ensure client hydration completed before opening drawer
    await page.waitForTimeout(400);
    await menuBtn.click();
    const drawerCinemaLink = page.locator("#site-drawer a.site-drawer-common-link[href='/cinema']");
    await drawerCinemaLink.waitFor({ state: "visible" });
    await page.waitForTimeout(250);
    const isHighlighted = await drawerCinemaLink.evaluate((el) => el.classList.contains("is-current"));
    assert(isHighlighted, "SiteDrawer Niu Cinema link should be highlighted on /cinema/game/[slug]");
    await page.screenshot({ path: join(ARTIFACT_DIR, "08-mobile-site-drawer-cinema.png"), fullPage: false });

    console.log("ALL NIU CINEMA UI ACCEPTANCE CHECKS & 9 SCREENSHOTS PASSED.");
  } finally {
    await browser?.close().catch(() => {});
    if (webProc && !webProc.killed) {
      webProc.kill("SIGTERM");
    }
    await client?.end().catch(() => {});
    await postgres?.stop().catch(() => {});
    await rm(workDir, { recursive: true, force: true }).catch(() => {});
  }
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
