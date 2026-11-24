import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:https";
import { createServer as createTcpServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { chromium, expect } from "@playwright/test";

const room = "11111111-1111-1111-1111-111111111111";
const uid = "9223372036854775807";
const password = "workbench-ui-fixture-password";
const studioPassword = "separate-studio-ui-fixture";
const upstreamToken = "listener-only-ui-fixture-token";
const malicious = "<img src=x onerror=alert(1)> 100%_\\ + &";
const screenshots = resolve("artifacts/danmu-audit");
const started = performance.now();
const temp = await mkdtemp(join(tmpdir(), "niuren-danmu-audit-ui-"));
const cert = join(temp, "cert.pem");
const key = join(temp, "key.pem");
const phase = (label) => console.log(`[audit UI] ${label} (${Math.round(performance.now() - started)} ms)`);
const hotCalls = [];
const historyCalls = [];
let mode = "normal";
let historySlow;
let releaseHot;
let activeHot = 0;
let maxActiveHot = 0;
let listener;
let next;
let browser;
let nextLog = "";
let stage = "preflight";
let sourceViolation = false;

const iso = (millis, extra = "") => new Date(millis).toISOString().replace("Z", `${extra}Z`);
const reply = (res, status, body, headers) => {
  res.writeHead(status, { "Content-Type": "application/json", ...headers });
  res.end(JSON.stringify(body));
};
const firstOccurred = iso(Date.now() - 3500, "457");

function source(req, res) {
  const url = new URL(req.url, "https://fixture.invalid");
  if (req.method !== "GET" || req.headers.authorization !== `Bearer ${upstreamToken}`) {
    sourceViolation = true;
    return reply(res, 401, {});
  }
  const params = Object.fromEntries(url.searchParams);
  const now = Date.now();
  const occurred = iso(now - 3500, "457");

  if (url.pathname === `/api/v1/rooms/${room}/messages`) {
    historyCalls.push(params);
    if (params.keyword_mode !== "literal" || params.time_precision !== "us" || params.limit !== "51") {
      sourceViolation = true;
      return reply(res, 400, {});
    }
    const records = (length, start = 0, content = malicious) => Array.from({ length }, (_, i) => ({
      ingest_id: `ffffffff-ffff-ffff-ffff-${String(1000 - start - i).padStart(12, "0")}`,
      room_id: room, session_id: null, occurred_at: params.cursor_at ?? firstOccurred,
      received_at: iso(now), sender_uid: uid, sender_name: "source-private-name",
      content: i === 0 ? content : `第 ${start + i + 1} 条弹幕`,
    }));
    if (params.keyword === "旧慢查询") {
      historySlow = () => reply(res, 200, records(1, 0, "旧响应"));
      return;
    }
    if (params.keyword === "无命中") return reply(res, 200, []);
    if (params.keyword === "新查询") return reply(res, 200, records(1, 0, "新查询结果"));
    return reply(res, 200, params.cursor_at ? records(2, 50, "第二页第一条") : records(51),
      { "X-Danmu-History-Order": params.order ?? "desc", "X-Danmu-History-Name-Filter": "literal" });
  }
  if (url.pathname !== "/api/v1/analytics/audit-frequency" || params.room_id !== room) {
    sourceViolation = true;
    return reply(res, 404, {});
  }
  hotCalls.push({ ...params, startedAt: Date.now() });
  activeHot += 1;
  maxActiveHot = Math.max(activeHot, maxActiveHot);
  res.once("close", () => { activeHot -= 1; });
  if (mode === "busy") return reply(res, 429, {}, { "Retry-After": "3" });
  if (mode === "unavailable") return reply(res, 503, {});
  const empty = mode === "empty";
  const stats = {
    room_id: room, window: params.window, threshold: Number(params.threshold),
    window_start: iso(now - Number.parseInt(params.window, 10) * 1000), window_end: iso(now),
    generated_at: iso(now + 5), total_messages: empty ? 0 : 936,
    users_truncated: !empty, contents_truncated: !empty,
    high_frequency_users: empty ? [] : Array.from({ length: 14 }, (_, index) => ({
      sender_uid: index === 0 ? uid : String(4500500 + index), count: 24 - index, last_occurred_at: occurred,
    })),
    high_frequency_contents: empty ? [] : [malicious, "这段好看", "原来是这样", "晚安", "收到", "今天吃什么", "牛棚集合", "闪现", "进度条", "哈哈哈哈", "这就来"]
      .map((content, index) => ({ content, count: 28 - index, unique_sender_count: 12 - index, last_occurred_at: occurred })),
  };
  if (mode === "slow") {
    releaseHot = () => reply(res, 200, stats);
    return;
  }
  return reply(res, 200, stats);
}

async function start() {
  execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1", "-subj", "/CN=127.0.0.1",
    "-addext", "subjectAltName=IP:127.0.0.1", "-keyout", key, "-out", cert], { stdio: "ignore" });
  listener = createServer({ cert: await readFile(cert), key: await readFile(key) }, source);
  listener.listen(0, "127.0.0.1");
  await once(listener, "listening");
  const upstream = `https://127.0.0.1:${listener.address().port}`;
  const portProbe = createTcpServer();
  portProbe.listen(0, "127.0.0.1");
  await once(portProbe, "listening");
  const port = portProbe.address().port;
  await new Promise((done) => portProbe.close(done));
  const origin = `http://127.0.0.1:${port}`;
  next = spawn(process.execPath, ["node_modules/next/dist/bin/next", "dev", "--webpack", "--hostname", "127.0.0.1", "--port", String(port)], {
    env: {
      ...process.env, NODE_ENV: "development", NEXT_TELEMETRY_DISABLED: "1", ALLOW_MISSING_AUDIO_FILES: "true",
      NEXT_PUBLIC_SITE_URL: origin, DATABASE_URL: "", AUTH_ENABLED: "false", DANMU_API_BASE_URL: "", DANMU_API_TOKEN: "",
      DANMU_AUDIT_PASSWORD: password, DANMU_AUDIT_SESSION_SECRET: "separate-audit-ui-test-secret-32-characters",
      DANMU_AUDIT_API_BASE_URL: upstream, DANMU_AUDIT_API_TOKEN: upstreamToken, DANMU_AUDIT_ROOM_ID: room,
      DANMU_STUDIO_PASSWORD: studioPassword, DANMU_STUDIO_SESSION_SECRET: "separate-studio-ui-test-secret-32-characters",
      NODE_EXTRA_CA_CERTS: cert,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  for (const stream of [next.stdout, next.stderr]) stream.on("data", (chunk) => { nextLog = (nextLog + chunk).slice(-8192); });
  await expect.poll(() => {
    if (next.exitCode !== null) throw new Error("Next exited during startup");
    return nextLog.includes("Ready in") && nextLog.includes(origin);
  }, { timeout: 20_000 }).toBe(true);
  return origin;
}

function privateHeaders(headers) {
  assert.match(headers["cache-control"], /\bprivate\b/);
  assert.match(headers["cache-control"], /\bno-store\b/);
  assert.doesNotMatch(headers["cache-control"], /public|s-maxage/);
}

try {
  phase("preflight · isolated fixtures");
  stage = "server startup";
  const origin = await start();
  await mkdir(screenshots, { recursive: true });
  phase("fixture and Next listening");

  stage = "anonymous policy and login";
  browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: "light" });
  await context.addInitScript(() => {
    Object.defineProperty(document, "hidden", { configurable: true, get: () => Boolean(window.auditFixtureHidden) });
  });
  const page = await context.newPage();
  const browserRequests = [];
  page.on("request", (request) => browserRequests.push({ url: request.url(), method: request.method() }));
  await context.route((url) => url.origin !== origin, (route) => route.abort());
  const redirect = await context.request.get(`${origin}/danmu/audit`, { maxRedirects: 0, timeout: 30_000 });
  assert.equal(redirect.status(), 307);
  // Next dev replaces HTML Cache-Control with its framework-wide HMR policy.
  assert.doesNotMatch(redirect.headers()["cache-control"], /public|s-maxage/);
  const publicPage = await context.request.get(`${origin}/danmu`);
  assert.equal(publicPage.status(), 200);
  assert.match(await publicPage.text(), /site-header/);
  const studio = await context.request.post(`${origin}/api/v1/danmu/studio/login`, {
    headers: { Origin: origin, Accept: "application/json" }, form: { password: studioPassword },
  });
  assert.equal(studio.status(), 200, `Studio login returned ${studio.status()}: ${await studio.text()}`);
  const unauthorized = await context.request.get(`${origin}/api/v1/danmu/audit/hot`);
  assert.equal(unauthorized.status(), 401);
  privateHeaders(unauthorized.headers());

  const loginPage = await page.goto(`${origin}/danmu/audit/login`);
  assert.doesNotMatch(loginPage.headers()["cache-control"], /public|s-maxage/);
  assert.match(loginPage.headers()["x-robots-tag"], /noindex/);
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  await expect(page.locator(".site-header, .site-footer")).toHaveCount(0);
  const passwordInput = page.getByLabel("访问密码");
  await passwordInput.fill(password);
  await page.getByRole("button", { name: "进入审计工作台" }).click();
  await expect(page).toHaveURL(`${origin}/danmu/audit`);
  const auditCookies = (await context.cookies()).filter((cookie) => cookie.name === "niuren_danmu_audit_session");
  assert.equal(auditCookies.length, 1);
  assert.equal(auditCookies[0].httpOnly, true);
  assert.ok(auditCookies[0].expires > Date.now() / 1000 + 2_591_000);
  phase("anonymous, shell and login checks passed");

  stage = "desktop history and linkage";
  const history = page.getByRole("region", { name: "历史弹幕", exact: true });
  const users = page.getByRole("region", { name: "高频用户榜", exact: true });
  const contents = page.getByRole("region", { name: "高频内容榜", exact: true });
  const nextPage = page.getByRole("button", { name: "下一页" });
  const previousPage = page.getByRole("button", { name: "上一页" });
  const uidInput = page.getByLabel("用户 UID", { exact: true });
  const nameInput = page.getByLabel("发送者昵称", { exact: true });
  const keywordInput = page.getByLabel("弹幕内容关键词");
  const queryButton = page.getByRole("button", { name: "查询", exact: true });
  const pause = page.getByRole("button", { name: "暂停监控" });
  const resume = page.getByRole("button", { name: "恢复监控" });
  await expect(history.getByRole("row")).toHaveCount(51);
  await expect(history.getByText(malicious, { exact: true })).toBeVisible();
  await expect(history.locator("img")).toHaveCount(0);
  await expect(users.getByText("仅展示部分排行")).toBeVisible();
  await expect(contents.getByText("仅展示部分排行")).toBeVisible();
  await expect(contents.getByText("12 位有效 UID")).toBeVisible();
  await expect(page.getByText("936 条")).toBeVisible();
  await expect(page.getByText("数据已连接")).toBeVisible();
  await expect(page.getByText("发送时间")).toHaveCSS("position", "sticky");
  assert.ok(await history.evaluate((node) => node.getBoundingClientRect().width / node.parentElement.clientWidth > .67));
  const scrolling = await page.locator(".audit-history-scroll, .audit-board-scroll").evaluateAll((elements) =>
    elements.map((node) => node.scrollHeight > node.clientHeight && getComputedStyle(node).overflowY === "auto"));
  assert.deepEqual(scrolling, [true, true, true]);

  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const firstMessage = history.getByRole("row").nth(1);
  await expect(firstMessage.getByText("source-private-name", { exact: true })).toBeVisible();
  const firstUid = firstMessage.getByText(uid, { exact: true });
  await expect(firstUid).toBeHidden();
  await firstMessage.getByText("查看 UID", { exact: true }).click();
  await expect(firstUid).toBeVisible();
  await firstMessage.getByRole("button", { name: `复制 UID ${uid}` }).click();
  await expect(history.getByText("UID 已复制")).toBeVisible();
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), uid);

  await firstMessage.getByRole("button", { name: "查看上下文" }).click();
  const messageContext = page.getByRole("dialog", { name: "弹幕上下文" });
  await expect(messageContext.locator(".audit-context-selected")).toHaveCount(1);
  assert.equal(historyCalls.at(-1).order, "asc");
  assert.equal(historyCalls.at(-1).sender_uid, undefined);
  assert.equal(Date.parse(historyCalls.at(-1).from), Date.parse(firstOccurred) - 120_000);
  await messageContext.getByRole("button", { name: "只看该用户" }).click();
  await expect.poll(() => historyCalls.at(-1).sender_uid).toBe(uid);
  await messageContext.getByRole("button", { name: "返回搜索结果" }).click();
  await expect(firstMessage.getByText("source-private-name")).toBeVisible();

  const oldHistoryCount = historyCalls.length;
  await uidInput.fill(uid);
  await nameInput.fill("private");
  await keywordInput.fill("100%_\\ + &");
  assert.equal(historyCalls.length, oldHistoryCount);
  await keywordInput.press("Enter");
  await expect(history.locator("mark")).toHaveText("100%_\\ + &");
  assert.equal(historyCalls.at(-1).sender_uid, uid);
  assert.equal(historyCalls.at(-1).sender_name, "private");
  assert.equal(historyCalls.at(-1).keyword, "100%_\\ + &");
  await page.route("**/api/v1/danmu/audit/messages", (route) =>
    route.fulfill({ status: 504, contentType: "text/plain", body: "Gateway Timeout" }), { times: 1 });
  await nextPage.click();
  await expect(history.getByRole("alert")).toHaveText("请求超时，请稍后重试。");
  await expect(history.getByText("第 1 页 · 本页 50 条")).toBeVisible();
  await history.getByRole("button", { name: "重试查询" }).click();
  await expect(history.getByText("第二页第一条")).toBeVisible();
  assert.match(historyCalls.at(-1).cursor_at, /\.\d{6}Z$/);
  assert.equal(historyCalls.at(-1).sender_name, "private");
  assert.equal(historyCalls.at(-1).ingest_id, undefined);
  assert.match(historyCalls.at(-1).cursor_id, /0951$/);
  await expect(nextPage).toBeDisabled();
  const hotBefore = hotCalls.length;
  await expect.poll(() => hotCalls.length).toBeGreaterThan(hotBefore);
  await expect(history.getByText("第 2 页 · 本页 2 条")).toBeVisible();
  await previousPage.click();
  await expect(history.getByText("第 1 页 · 本页 50 条")).toBeVisible();

  await users.getByRole("button", { name: new RegExp(uid) }).click();
  const related = page.getByRole("region", { name: "相关弹幕查询结果" });
  await expect(related.getByText("第 1 页 · 本页 50 条")).toBeVisible();
  await expect(uidInput).toHaveValue(uid);
  await expect(keywordInput).toHaveValue("");
  await contents.getByRole("button", { name: /100%/ }).click();
  await expect(related.locator("mark")).toHaveText(malicious);
  await expect(uidInput).toHaveValue("");
  await expect(keywordInput).toHaveValue(malicious);
  await expect(related.getByText(/字面量子字符串匹配/)).toBeVisible();
  await keywordInput.fill("旧慢查询");
  await queryButton.click();
  await expect.poll(() => Boolean(historySlow)).toBe(true);
  await keywordInput.fill("新查询");
  await queryButton.click();
  await expect(history.getByText("新查询结果")).toBeVisible();
  historySlow();
  await expect(history.getByText("新查询结果")).toBeVisible();
  await expect(history.getByText("旧响应")).toHaveCount(0);
  await keywordInput.fill("无命中");
  await queryButton.click();
  await expect(history.getByText("没有符合条件的弹幕。")).toBeVisible();
  await expect(nextPage).toBeDisabled();
  const todayStart = Date.parse(historyCalls.at(-1).from);
  await history.getByRole("button", { name: /继续查/ }).click();
  await expect.poll(() => Date.parse(historyCalls.at(-1).to)).toBe(todayStart);
  assert.equal(Date.parse(historyCalls.at(-1).from), todayStart - 86_400_000);
  await page.getByRole("button", { name: "重置" }).click();
  await expect(history.getByRole("row")).toHaveCount(51);
  await page.getByRole("button", { name: "刷新查询" }).click();
  await expect(history.getByRole("row")).toHaveCount(51);
  await page.screenshot({ path: join(screenshots, "desktop.png"), animations: "disabled", style: "nextjs-portal { display: none !important }" });
  phase("desktop history, linkage, pagination and screenshot passed");

  stage = "live scheduling and errors";
  mode = "slow";
  await expect.poll(() => Boolean(releaseHot)).toBe(true);
  const slow = hotCalls.length;
  await delay(2100); // Cross one polling interval while the server holds the response open.
  assert.equal(hotCalls.length, slow);
  mode = "normal";
  releaseHot();
  await expect.poll(() => hotCalls.length).toBeGreaterThan(slow);
  assert.equal(maxActiveHot, 1);
  const count = hotCalls.length;
  await expect.poll(() => hotCalls.length).toBeGreaterThan(count);
  const cadence = hotCalls.at(-1).startedAt - hotCalls.at(-2).startedAt;
  assert.ok(cadence >= 1850 && cadence < 2600, `Expected 2s cadence, got ${cadence}ms`);

  await pause.click();
  await expect(page.getByText("监控已暂停")).toBeVisible();
  const paused = hotCalls.length;
  await page.getByRole("button", { name: "刷新查询" }).click();
  await expect(history.getByRole("row")).toHaveCount(51);
  await delay(2100); // Verify a timer cannot fire while manually paused.
  assert.equal(hotCalls.length, paused);

  const lockName = "niuren-danmu-audit-hot";
  const secondTab = await context.newPage();
  await secondTab.goto(`${origin}/robots.txt`);
  await secondTab.evaluate((name) => new Promise((acquired) => {
    void navigator.locks.request(name, () => new Promise((release) => {
      window.releaseAuditMonitorLock = release;
      acquired(true);
    }));
  }), lockName);
  await page.bringToFront();
  await resume.click();
  await expect.poll(() => page.evaluate(async (name) => (await navigator.locks.query()).pending
    .some((item) => item.name === name), lockName)).toBe(true);
  assert.equal(hotCalls.length, paused);
  await secondTab.evaluate(() => { window.releaseAuditMonitorLock(); });
  await secondTab.close();
  await expect.poll(() => hotCalls.length, { timeout: 1500 }).toBeGreaterThan(paused);

  await page.evaluate(() => {
    window.auditFixtureHidden = true;
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect(page.getByText("监控已暂停")).toBeVisible();
  const hidden = hotCalls.length;
  await delay(2100); // Verify a timer cannot fire while document.hidden.
  assert.equal(hotCalls.length, hidden);
  await page.evaluate(() => {
    window.auditFixtureHidden = false;
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect.poll(() => hotCalls.length, { timeout: 1500 }).toBeGreaterThan(hidden);

  const threshold = page.getByLabel("阈值");
  await threshold.fill("1");
  await threshold.press("Enter");
  await expect(page.getByText("请输入 2～1000 的整数。")).toBeVisible();
  await threshold.fill("11");
  await threshold.press("Enter");
  await expect.poll(() => hotCalls.at(-1).threshold).toBe("11");
  await expect(page.getByText("数据已连接")).toBeVisible();

  mode = "busy";
  await expect(page.getByText(/按服务器指定时间重试/)).toBeVisible();
  await expect(page.getByText(/数据已过期/)).toBeVisible();
  const busyAt = hotCalls.at(-1).startedAt;
  mode = "unavailable";
  await expect(page.getByText(/数据暂不可用，将自动重试/)).toBeVisible();
  assert.ok(hotCalls.at(-1).startedAt - busyAt >= 2900);
  await expect(page.getByText(/数据已过期/)).toBeVisible();
  const unavailableAt = hotCalls.at(-1).startedAt;
  await expect.poll(() => hotCalls.at(-1).startedAt, { timeout: 5200 }).toBeGreaterThan(unavailableAt);
  assert.ok(hotCalls.at(-1).startedAt - unavailableAt >= 3900);
  await page.getByRole("button", { name: "30s" }).click();
  await expect.poll(() => hotCalls.at(-1).window, { timeout: 1500 }).toBe("30s");
  await expect(page.getByText(/数据暂不可用，将自动重试/)).toBeVisible();
  await expect(users.getByText(uid)).toHaveCount(0);
  await expect(page.getByText(/数据已过期/)).toHaveCount(0);

  mode = "empty";
  await page.getByRole("button", { name: "10s" }).click();
  await expect(page.getByText("当前窗口暂无弹幕。")).toBeVisible();
  await expect(users.getByText("当前窗口无命中。")).toBeVisible();
  await expect(contents.getByText("当前窗口无命中。")).toBeVisible();
  phase("polling, pause, visibility, threshold, Retry-After and empty data passed");

  stage = "mobile, privacy and logout";
  mode = "normal";
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(users.getByText(uid)).toBeVisible();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
  const [historyBounds, usersBounds] = await Promise.all([history.boundingBox(), users.boundingBox()]);
  assert.ok(usersBounds.y > historyBounds.y + historyBounds.height);
  await page.screenshot({ path: join(screenshots, "mobile-dark.png"), fullPage: true, animations: "disabled", style: "nextjs-portal { display: none !important }" });
  assert.ok(browserRequests.every(({ url }) => !url.includes(uid) && !url.includes(upstreamToken) && !url.includes("danmu-listener")));
  assert.ok(browserRequests.some(({ url, method }) => url.endsWith("/audit/messages") && method === "POST"));
  assert.equal(await page.evaluate(() => localStorage.length), 0);
  assert.equal(sourceViolation, false);

  await context.clearCookies({ name: "niuren_danmu_audit_session" });
  await expect(page).toHaveURL(`${origin}/danmu/audit/login`);
  await expect(page.getByText(malicious, { exact: true })).toHaveCount(0);
  const afterSessionLoss = hotCalls.length;
  assert.equal((await context.request.get(`${origin}/api/v1/danmu/audit/hot`)).status(), 401);
  assert.equal(hotCalls.length, afterSessionLoss);
  await passwordInput.fill(password);
  await page.getByRole("button", { name: "进入审计工作台" }).click();
  await expect(page.getByRole("button", { name: "退出登录" })).toBeVisible();
  await page.getByRole("button", { name: "退出登录" }).click();
  await expect(page).toHaveURL(`${origin}/danmu/audit/login`);
  assert.equal((await context.cookies()).some((cookie) => cookie.name === "niuren_danmu_audit_session"), false);
  phase("mobile, session expiration and logout passed");
} catch (error) {
  console.error(`[audit UI] FAILED at ${stage}`);
  if (nextLog) console.error(nextLog.replaceAll(password, "[redacted]").replaceAll(upstreamToken, "[redacted]"));
  throw error;
} finally {
  if (browser) await browser.close();
  if (next && next.exitCode === null && next.signalCode === null) {
    const exited = once(next, "exit");
    next.kill("SIGTERM");
    await exited;
  }
  if (listener?.listening) {
    listener.closeAllConnections();
    listener.close();
    await once(listener, "close");
  }
  await rm(temp, { recursive: true, force: true });
  phase("cleanup finished");
}
