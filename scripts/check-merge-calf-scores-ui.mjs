import { chromium, expect } from "@playwright/test";
import { createServer } from "node:net";
import { mkdtemp, readdir, readFile, open } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { randomBytes, randomUUID } from "node:crypto";
import EmbeddedPostgres from "embedded-postgres";
import pg from "pg";

// A disposable real database, real email-OTP/session routes and real score routes.
// AUTH_DEV_OTP suppresses external email only in development; never modifies .env files.
async function unusedPort() {
  const server = createServer();
  await new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
  const port = server.address().port;
  await new Promise(resolve => server.close(resolve)); return port;
}
const directory = await mkdtemp(join(tmpdir(), "niuren-calf-scores-ui-"));
const databasePort = await unusedPort(), webPort = await unusedPort();
const base = `http://127.0.0.1:${webPort}`;
const database = new EmbeddedPostgres({ databaseDir: join(directory, "db"), port: databasePort, user: "postgres", password: "local-test-only", persistent: false, onLog() {}, onError() {} });
let pool, app, browser, log;
// Keep embedded-postgres beforeExit cleanup from racing asynchronous teardown.
const keepAlive = setInterval(() => {}, 60_000);
try {
  await database.initialise(); await database.start();
  pool = new pg.Pool({ connectionString: `postgresql://postgres:local-test-only@127.0.0.1:${databasePort}/postgres` });
  for (const file of (await readdir("deploy/postgres")).filter(name => name.endsWith(".sql")).sort()) await pool.query(await readFile(join("deploy/postgres", file), "utf8"));
  log = await open(join(directory, "next.log"), "w");
  app = spawn(process.execPath, ["node_modules/next/dist/bin/next", "dev", "--webpack", "--hostname", "127.0.0.1", "--port", String(webPort)], {
    env: { ...process.env, AUTH_ENABLED: "true", AUTH_DEV_OTP: "123456", AUTH_RATE_LIMITS_ENABLED: "true",
      DATABASE_URL: `postgresql://postgres:local-test-only@127.0.0.1:${databasePort}/postgres`, DATABASE_SSL: "false",
      BETTER_AUTH_SECRET: randomBytes(32).toString("hex"), RATING_COOKIE_SECRET: randomBytes(32).toString("hex"),
      BETTER_AUTH_URL: base, NEXT_PUBLIC_SITE_URL: base, ALLOW_MISSING_AUDIO_FILES: "true", NEXT_TELEMETRY_DISABLED: "1" },
    stdio: ["ignore", log.fd, log.fd],
  });
  let ready = false;
  for (let attempt = 0; attempt < 90; attempt++) {
    if (app.exitCode !== null) throw new Error("Preview server exited; inspect " + directory);
    try { if ((await fetch(base + "/health", { signal: AbortSignal.timeout(2000) })).ok) { ready = true; break; } } catch {}
    await new Promise(resolve => setTimeout(resolve, 1000));
  }
  if (!ready) throw new Error("Preview did not start; inspect " + directory);
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors = [], submissions = [];
  let failWrites = false, failBoard = false;
  page.on("pageerror", error => errors.push(error.message));
  const closeIntro = async (start = false) => {
    const intro = page.getByRole("dialog", { name: "先玩个明白", exact: true });
    await intro.waitFor({ state: "visible" });
    await intro.getByRole("button", { name: start ? "开始游戏" : "先看看", exact: true }).click();
  };
  await page.route("**/api/v1/merge-calf/scores", async route => {
    submissions.push(route.request().postDataJSON());
    if (failWrites) await route.abort("internetdisconnected");
    else await route.continue();
  });
  await page.route("**/api/v1/merge-calf/leaderboard", async route => {
    if (failBoard) await route.fulfill({ status: 503, json: { enabled: false, signedIn: false, entries: [], viewer: null, total: 0, error: "测试中的服务故障" } });
    else await route.continue();
  });
  await page.goto(base + "/games/merge-calf?profile=B&seed=score-e2e");
  await page.clock.install();
  await closeIntro(true);
  await expect(page.getByRole("button", { name: "暂停", exact: true })).toBeEnabled();
  if (process.argv.includes("--records-only")) {
    const ids = { rejected: randomUUID(), old: randomUUID(), pending: randomUUID() };
    await page.evaluate((ids) => {
      const prefix = "niuren:merge-calf:score:v1:";
      for (const [kind, runId] of Object.entries(ids)) {
        const run = { runId, drops: 100, cleared: Array(12).fill(0), clearUses: 0, score: 10,
          highestLevel: 5, frames: 2400, merges: [0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0],
          clearGain: 0, spent: 0, seed: "score-fixture", profile: "B", ruleVersion: "merge-calf-pace-v1-B" };
        localStorage.setItem(prefix + runId, JSON.stringify({ version: 1, run, ownerId: kind === "old" ? "previous-account" : null,
          claim: false, createdAt: Date.now(), attempts: 0, nextAttemptAt: 0, ...(kind === "rejected" ? { rejected: "规则版本已更新" } : {}) }));
      }
      window.dispatchEvent(new Event("storage"));
    }, ids);
    const manager = page.getByTestId("calf-score-records");
    await expect(manager.locator("summary")).toContainText("管理未上传成绩（3）");
    await expect(page.getByTestId("calf-pending-scores")).toContainText("待上传 1 局");
    await manager.locator("summary").click();
    const rejected = manager.locator(`[data-run-id="${ids.rejected}"]`);
    await expect(rejected).toContainText("规则版本已更新");
    const pending = manager.locator(`[data-run-id="${ids.pending}"]`);
    await expect(pending.getByRole("button", { name: "移除记录", exact: true })).toHaveCount(0);
    await page.screenshot({ path: join(directory, "record-management-desktop.png"), fullPage: true });
    await rejected.getByRole("button", { name: "移除记录", exact: true }).click();
    await rejected.getByRole("button", { name: "取消", exact: true }).click();
    await expect(rejected).toBeVisible();
    await rejected.getByRole("button", { name: "移除记录", exact: true }).click();
    await rejected.getByRole("button", { name: "确认移除", exact: true }).click();
    await expect(rejected).toHaveCount(0);
    await page.reload();
    await closeIntro();
    await page.getByRole("button", { name: "开始游戏", exact: true }).waitFor();
    await expect(manager.locator("summary")).toContainText("管理未上传成绩（2）");
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole("button", { name: "排行", exact: true }).click();
    await manager.locator("summary").click();
    const old = manager.locator(`[data-run-id="${ids.old}"]`);
    await expect(old).toContainText("请使用原账号登录后补传");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: join(directory, "record-management-mobile.png"), fullPage: true });
    await old.getByRole("button", { name: "移除记录", exact: true }).click();
    await old.getByRole("button", { name: "确认移除", exact: true }).click();
    await expect(old).toHaveCount(0);
    await expect(manager.locator("summary")).toContainText("管理未上传成绩（1）");
    await expect(pending).toContainText("登录后可保存");
    const keys = await page.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith("niuren:merge-calf:score:v1:")));
    expect(keys).toEqual(["niuren:merge-calf:score:v1:" + ids.pending]);
    expect(submissions).toHaveLength(0);
    expect((await pool.query("SELECT COUNT(*)::integer AS count FROM merge_calf_scores")).rows[0].count).toBe(0);
    expect(errors).toEqual([]);
    console.log("PASS: rejected/old-account cleanup; confirm/cancel; durable deletion; normal pending protected; no score writes; desktop/mobile. Artifacts: " + directory);
  } else {
  async function finishGame() {
    if (await page.getByRole("button", { name: "开始游戏", exact: true }).isVisible()) await page.getByRole("button", { name: "开始游戏", exact: true }).click();
    const canvas = page.getByTestId("calf-board"), box = await canvas.boundingBox();
    for (let drop = 0; drop < 650; drop++) {
      if (await page.getByRole("region", { name: "本局结束", exact: true }).count()) break;
      await canvas.click({ position: { x: box.width * (.05 + .9 * ((drop * 73) % 101) / 100), y: 65 }, force: true });
      await page.clock.runFor(650);
    }
    await expect(page.getByRole("region", { name: "本局结束", exact: true })).toBeVisible();
    expect(Number(await page.getByTestId("calf-score").textContent())).toBeGreaterThan(0);
  }
  async function playUntilScored() {
    if (await page.getByRole("button", { name: "开始游戏", exact: true }).isVisible()) {
      await page.getByRole("button", { name: "开始游戏", exact: true }).click();
    }
    const canvas = page.getByTestId("calf-board"), box = await canvas.boundingBox();
    for (let drop = 0; drop < 200; drop++) {
      if (Number(await page.getByTestId("calf-score").textContent()) > 0) return;
      await canvas.click({ position: { x: box.width * (.2 + .6 * ((drop * 37) % 101) / 100), y: 65 }, force: true });
      await page.clock.runFor(650);
    }
    throw new Error("Manual-settlement run did not score");
  }
  await finishGame();
  await expect(page.getByTestId("calf-pending-scores")).toContainText("待上传 1 局");
  expect(submissions).toHaveLength(0); // No anonymous POSTs; preserve the run for login.
  const initial = await page.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith("niuren:merge-calf:score:v1:")));
  expect(initial).toHaveLength(1);
  await page.getByRole("button", { name: "登录并保存成绩", exact: true }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("邮箱", { exact: true }).fill("calf-browser@example.test");
  await dialog.getByRole("button", { name: "发送验证码", exact: true }).click();
  await dialog.getByLabel("六位验证码", { exact: true }).fill("123456");
  await dialog.getByRole("button", { name: "验证并登录", exact: true }).click();
  await expect(page.getByRole("button", { name: "收下通行证", exact: true })).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: "收下通行证", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect.poll(async () => (await pool.query("SELECT SUM(plays)::integer AS plays FROM merge_calf_scores")).rows[0].plays).toBe(1);
  const first = submissions[0];
  expect(first.seed).toBe("score-e2e");
  expect(first.comboHits).toHaveLength(101);
  expect(first.comboHits.reduce((sum, count) => sum + count, 0)).toBe(first.merges.reduce((sum, count) => sum + count, 0));
  await expect(page.getByTestId("calf-pending-scores")).toHaveCount(0);
  console.log("PASS: real OTP login -> session cookie -> guest score claimed and saved");

  failWrites = true;
  await page.locator("[data-testid=calf-experiments] > summary").click();
  await page.getByRole("button", { name: "按此 seed 重开", exact: true }).click();
  await page.locator("[data-testid=calf-experiments] > summary").click();
  await finishGame(); // Same seed, new run ID; this submission deliberately loses its connection.
  await expect.poll(() => submissions.length).toBeGreaterThan(1);
  expect(submissions[1].seed).toBe(first.seed);
  expect(submissions[1].runId).not.toBe(first.runId);
  await expect(page.getByTestId("calf-pending-scores")).toContainText("待上传 1 局");
  await page.getByRole("button", { name: "再来一局", exact: true }).click();
  await expect(page.getByTestId("calf-pending-scores")).toContainText("待上传 1 局");
  await page.reload();
  await closeIntro();
  await page.getByRole("button", { name: "开始游戏", exact: true }).waitFor();
  await expect(page.getByTestId("calf-pending-scores")).toContainText("待上传 1 局");
  failWrites = false;
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await page.clock.runFor(10_000);
  await expect.poll(async () => (await pool.query("SELECT SUM(plays)::integer AS plays FROM merge_calf_scores")).rows[0].plays).toBe(2);
  await expect(page.getByTestId("calf-pending-scores")).toHaveCount(0);
  const board = await page.request.get(base + "/api/v1/merge-calf/leaderboard");
  expect((await board.json()).viewer.plays).toBe(2);
  expect((await pool.query("SELECT COUNT(*)::integer AS count FROM merge_calf_score_submissions")).rows[0].count).toBe(2);
  console.log("PASS: same-seed replay -> offline -> restart -> reload -> recovery; database counts exactly two runs");

  await playUntilScored();
  await page.getByRole("button", { name: "暂停", exact: true }).click();
  await page.getByRole("button", { name: "结束本局并结算", exact: true }).click();
  const settlement = page.getByRole("alertdialog");
  await expect(settlement).toContainText("本局不能继续");
  await settlement.getByRole("button", { name: "确认结束并结算", exact: true }).click();
  await expect(page.getByRole("region", { name: "本局结束", exact: true })).toBeVisible();
  await expect.poll(async () => (await pool.query("SELECT SUM(plays)::integer AS plays FROM merge_calf_scores")).rows[0].plays).toBe(3);
  await expect(page.getByTestId("calf-pending-scores")).toHaveCount(0);
  expect((await pool.query("SELECT COUNT(*)::integer AS count FROM merge_calf_score_submissions")).rows[0].count).toBe(3);
  console.log("PASS: pause -> confirm manual settlement -> end screen -> score saved");

  failBoard = true; await page.reload(); await closeIntro();
  await expect(page.getByText("榜单没读出来", { exact: true })).toBeVisible();
  await expect(page.getByText("排行榜暂未开放", { exact: true })).toHaveCount(0);
  failBoard = false; await page.getByRole("button", { name: "重试", exact: true }).click();
  await expect(page.getByRole("list", { name: "合成大牛崽最高分榜" })).toBeVisible();
  expect(errors).toEqual([]);
  await page.screenshot({ path: join(directory, "scores-desktop.png"), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "排行", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "排行榜", exact: true })).toBeVisible();
  await page.screenshot({ path: join(directory, "scores-mobile.png"), fullPage: true });
  console.log("PASS: 503 UI is recoverable; desktop/mobile leaderboard; artifacts: " + directory);
  }
} finally {
  await browser?.close();
  await pool?.end();
  if (app && app.exitCode === null) { app.kill("SIGTERM"); await Promise.race([once(app, "exit"), new Promise(resolve => setTimeout(resolve, 5000))]); }
  await log?.close(); await database.stop().catch(() => {});
  clearInterval(keepAlive);
}
