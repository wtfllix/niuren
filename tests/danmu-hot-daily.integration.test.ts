import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:net";
import EmbeddedPostgres from "embedded-postgres";
import type { Pool } from "pg";
import { parseEnv } from "node:util";

vi.mock("@/lib/interaction-guard", () => ({ lockInteractionWrite: async () => {} }));

let postgres: EmbeddedPostgres;
let pool: Pool;
let hot: typeof import("@/lib/danmu-hot-server");
const clientEnds: Promise<void>[] = [];
beforeAll(async () => {
  const server = createServer();
  await new Promise<void>((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
  const port = (server.address() as { port: number }).port;
  await new Promise<void>((resolve) => server.close(() => resolve()));
  postgres = new EmbeddedPostgres({ databaseDir: await mkdtemp(join(tmpdir(), "niuren-danmu-daily-")), port, user: "postgres", password: "test-only", persistent: false, onLog: () => {}, onError: () => {} });
  await postgres.initialise();
  await postgres.start();
  vi.stubEnv("DATABASE_URL", `postgresql://postgres:test-only@127.0.0.1:${port}/postgres`);
  vi.stubEnv("DANMU_HOT_RANKING_ENABLED", "true");
  pool = (await import("@/lib/database")).getDatabasePool()!;
  pool.on("connect", (client) => { clientEnds.push(new Promise<void>((resolve) => client.once("end", resolve))); });
  for (const file of ["009-danmu-hot-ranking.sql", "010-danmu-hot-session-counts.sql", "012-danmu-hot-windows.sql"]) {
    await pool.query(await readFile(join("deploy/postgres", file), "utf8"));
  }
  hot = await import("@/lib/danmu-hot-server");
}, 60000);
beforeEach(async () => { await pool.query("TRUNCATE danmu_hot_items CASCADE"); });
afterAll(async () => { await pool?.end(); await Promise.all(clientEnds); global.niurenDatabasePool = undefined; await new Promise((resolve) => setTimeout(resolve, 100)); await postgres?.stop(); vi.unstubAllEnvs(); }, 30000);
const message = (content: string, messageCount: number) => ({ content, messageCount, rank: 1 });

it("atomically imports a batch, keeps skipped/other windows, and preserves curated merged identities", async () => {
  const date = "2026-09-02";
  await hot.importDanmuWindowTopMessages(date, 0, [message("original", 20), message("variant", 5)]);
  await hot.importDanmuWindowTopMessages(date, 1, [message("original", 8)]);
  await hot.importDanmuWindowTopMessages(date, 2, [message("original", 9)]);
  await hot.importDanmuWindowTopMessages("2026-09-01", 0, [message("original", 7)]);
  const rows = await hot.getAdminDanmuHotItems("pending", "", date, "windows");
  const target = rows.find((row) => row.content === "original")!;
  await hot.mergeDanmuHotItems(rows.find((row) => row.content === "variant")!.id, target.id, "admin");
  await hot.reviewDanmuHotItem(target.id, "published", "curated", "admin");
  const windows = [{ index: 0, skipped: false, items: [message("original", 21), message("variant", 6)] },
    { index: 1, skipped: true, items: [] }];
  for (let i = 0; i < 2; i++) {
    expect(await hot.importDanmuDayWindowSnapshot(date, [message("original", 50), message("variant", 10)], windows))
      .toMatchObject({ completed: 1, skipped: 1, total: 2 });
    const [item] = await hot.getAdminDanmuHotItems("published", "", date, "windows");
    expect(item).toMatchObject({ id: target.id, content: "curated", dayMessageCount: 60, peakMessageCount: 27, peakWindowIndex: 0 });
    expect(item.variants).toHaveLength(2);
  }
  expect((await pool.query("SELECT window_index, SUM(message_count)::int AS count FROM danmu_hot_window_counts WHERE observed_date=$1 GROUP BY window_index ORDER BY window_index", [date])).rows)
    .toEqual([{ window_index: 0, count: 27 }, { window_index: 1, count: 8 }, { window_index: 2, count: 9 }]);
  await hot.importDanmuDayWindowSnapshot(date, [], [{ index: 0, skipped: false, items: [] }]);
  expect((await hot.getAdminDanmuHotItems("published", "", date, "windows"))[0]).toMatchObject({ dayMessageCount: 17, peakMessageCount: 9 });
  expect((await hot.getAdminDanmuHotItems("published", "", "2026-09-01", "windows"))[0].dayMessageCount).toBe(7);
});

it("rolls back daily and window replacements together when a batch write fails", async () => {
  const date = "2026-09-02";
  await hot.importDanmuDailyTopMessages(date, [message("original", 100)]);
  await hot.importDanmuWindowTopMessages(date, 0, [message("original", 20)]);
  await pool.query("ALTER TABLE danmu_hot_window_counts ADD CONSTRAINT test_reject_count CHECK (message_count <> 999) NOT VALID");
  try {
    await expect(hot.importDanmuDayWindowSnapshot(date, [message("new daily", 5)], [{ index: 0, skipped: false, items: [message("new window", 999)] }])).rejects.toThrow();
    expect((await hot.getAdminDanmuHotItems("pending", "", date))[0]).toMatchObject({ content: "original", dayMessageCount: 100 });
    expect((await hot.getAdminDanmuHotItems("pending", "", date, "windows"))[0]).toMatchObject({ content: "original", peakMessageCount: 20 });
    expect((await pool.query("SELECT COUNT(*)::int AS count FROM danmu_hot_items")).rows[0].count).toBe(1);
  } finally { await pool.query("ALTER TABLE danmu_hot_window_counts DROP CONSTRAINT test_reject_count"); }
});

it("handles the maximum batch and normalized duplicates without per-message queries", async () => {
  const windows = Array.from({ length: 144 }, (_, index) => ({ index, skipped: false,
    items: Array.from({ length: 50 }, (_, rank) => ({ content: `batch ${index} item ${rank}`, messageCount: 10, rank: rank + 1 })) }));
  windows[0].items[0].content = "Ａ B";
  windows[0].items[1].content = "A  B";
  const started = performance.now();
  const result = await hot.importDanmuDayWindowSnapshot("2026-09-02", [], windows);
  console.log(`Batch import fixture: ${result.imported} rows in ${Math.round(performance.now() - started)}ms`);
  expect(result).toMatchObject({ completed: 144, skipped: 0, imported: 7199 });
  expect((await pool.query("SELECT COUNT(*)::int AS count FROM danmu_hot_window_counts")).rows[0].count).toBe(7199);
  expect((await hot.getAdminDanmuHotItems("pending", "A B", "2026-09-02", "windows"))[0].peakMessageCount).toBe(20);
});

it.skipIf(process.env.DANMU_BATCH_LIVE_TEST !== "1")("imports a read-only live listener snapshot into the temporary test database", async () => {
  const configuration: Record<string, string> = {};
  for (const file of [".env", ".env.local", ".env.development", ".env.development.local"]) {
    try { Object.assign(configuration, parseEnv(await readFile(file, "utf8"))); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
  }
  for (const key of ["DANMU_API_BASE_URL", "DANMU_API_TOKEN", "DANMU_EXTERNAL_ROOM_ID"]) {
    const value = process.env[key] || configuration[key];
    expect(Boolean(value), `Missing ${key}`).toBe(true);
    vi.stubEnv(key, value!);
  }
  const { getDanmuDayWindowTopMessages, getDanmuTopMessagesForDate } = await import("@/lib/danmu/client");
  const date = "2026-09-06";
  const start = performance.now();
  const batch = await getDanmuDayWindowTopMessages(date);
  const fetched = performance.now();
  const daily = await getDanmuTopMessagesForDate(date);
  const beforeWrite = performance.now();
  const result = await hot.importDanmuDayWindowSnapshot(date, daily.items, batch.windows);
  const end = performance.now();
  expect(result.total).toBe(144);
  expect(result.completed + result.skipped).toBe(144);
  expect((await hot.getAdminDanmuHotItems("pending", "", date, "windows")).length).toBeGreaterThan(0);
  console.log(JSON.stringify({ liveBatch: "passed", batchMs: Math.round(fetched - start), dailyMs: Math.round(beforeWrite - fetched),
    importMs: Math.round(end - beforeWrite), totalMs: Math.round(end - start), ...result }));
}, 60_000);

it("sums upstream text variants that normalize to the same ID within a snapshot", async () => {
  await hot.importDanmuWindowTopMessages("2026-09-02", 0, [message("Ａ B", 8), message("A  B", 5)]);
  let rows = await hot.getAdminDanmuHotItems("pending", "", "2026-09-02", "windows");
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ dayMessageCount: 13, peakMessageCount: 13 });
  await hot.importDanmuWindowTopMessages("2026-09-02", 0, [message("Ａ B", 8), message("A  B", 5)]);
  rows = await hot.getAdminDanmuHotItems("pending", "", "2026-09-02", "windows");
  expect(rows[0].dayMessageCount).toBe(13);
});

it("finds window-only candidates, uses lower bounds, and replaces only the requested window", async () => {
  await hot.importDanmuWindowTopMessages("2026-09-02", 1, [message("short burst", 20)]);
  await hot.importDanmuWindowTopMessages("2026-09-02", 2, [message("short burst", 5)]);
  expect(await hot.getAdminDanmuHotItems("pending", "", "2026-09-02")).toEqual([]);
  let [item] = await hot.getAdminDanmuHotItems("pending", "", "2026-09-02", "windows");
  expect(item).toMatchObject({ dayMessageCount: 25, dayCountExact: false, peakMessageCount: 20, peakWindowIndex: 1, totalMessageCount: 25 });
  await hot.reviewDanmuHotItem(item.id, "published", "edited burst", "admin");
  await hot.importDanmuWindowTopMessages("2026-09-02", 1, [message("short burst", 21)]);
  [item] = await hot.getAdminDanmuHotItems("published", "", "2026-09-02", "windows");
  expect(item).toMatchObject({ content: "edited burst", dayMessageCount: 26, peakMessageCount: 21 });
  await hot.importDanmuDailyTopMessages("2026-09-02", [message("short burst", 30)]);
  [item] = await hot.getAdminDanmuHotItems("published", "", "2026-09-02", "windows");
  expect(item).toMatchObject({ dayMessageCount: 30, dayCountExact: true, totalMessageCount: 30 });
  await hot.importDanmuWindowTopMessages("2026-09-02", 1, []);
  [item] = await hot.getAdminDanmuHotItems("published", "", "2026-09-02", "windows");
  expect(item).toMatchObject({ dayMessageCount: 30, peakMessageCount: 5, peakWindowIndex: 2 });
  await hot.importDanmuDailyTopMessages("2026-09-02", []);
  [item] = await hot.getAdminDanmuHotItems("published", "", "2026-09-02", "windows");
  expect(item).toMatchObject({ dayMessageCount: 5, dayCountExact: false });
});

it("merges variants by the same time window rather than adding unrelated peaks", async () => {
  await hot.importDanmuWindowTopMessages("2026-09-02", 1, [message("original", 20), message("variant", 5)]);
  await hot.importDanmuWindowTopMessages("2026-09-02", 2, [message("original", 2), message("variant", 19)]);
  const rows = await hot.getAdminDanmuHotItems("pending", "", "2026-09-02", "windows");
  await hot.mergeDanmuHotItems(rows.find((x) => x.content === "variant")!.id, rows.find((x) => x.content === "original")!.id, "admin");
  const [item] = await hot.getAdminDanmuHotItems("pending", "", "2026-09-02", "windows");
  expect(item).toMatchObject({ dayMessageCount: 46, dayCountExact: false, peakMessageCount: 25, peakWindowIndex: 1, firstSeenDate: "2026-09-02", lastSeenDate: "2026-09-02" });
  expect(item.variants).toHaveLength(2);
});

it("keeps candidates beyond 200 available through stable pages", async () => {
  for (let slot = 0; slot < 5; slot++) {
    await hot.importDanmuWindowTopMessages("2026-09-02", slot, Array.from({ length: 50 }, (_, index) => ({ content: `candidate ${slot}-${index}`, messageCount: 10, rank: index + 1 })));
  }
  const ids = [];
  for (const offset of [0, 100, 200]) {
    const rows = await hot.getAdminDanmuHotItems("pending", "", "2026-09-02", "windows", offset);
    expect(rows.length).toBe(offset === 200 ? 50 : 101);
    ids.push(...rows.slice(0, 100).map((item) => item.id));
  }
  expect(new Set(ids).size).toBe(250);
});

it("uses daily ranking, replaces snapshots and preserves review state across dates", async () => {
  await hot.importDanmuDailyTopMessages("2026-09-01", [message("historical", 1000), message("today", 1)]);
  await hot.importDanmuDailyTopMessages("2026-09-02", [message("historical", 2), message("today", 30)]);
  let rows = await hot.getAdminDanmuHotItems("pending", "", "2026-09-02");
  expect(rows.map((row) => [row.content, row.dayMessageCount])).toEqual([["today", 30], ["historical", 2]]);
  const id = rows[0].id;
  await hot.reviewDanmuHotItem(id, "published", "curated", "admin");
  await hot.importDanmuDailyTopMessages("2026-09-02", [message("today", 40)]);
  expect(await hot.getAdminDanmuHotItems("pending", "", "2026-09-02")).toEqual([]);
  rows = await hot.getAdminDanmuHotItems("published", "", "2026-09-02");
  expect(rows[0]).toMatchObject({ id, content: "curated", dayMessageCount: 40, totalMessageCount: 41 });
  expect((await hot.getAdminDanmuHotItems("pending", "", "2026-09-01"))[0].content).toBe("historical");
  await hot.importDanmuDailyTopMessages("2026-09-02", []);
  expect(await hot.getAdminDanmuHotItems("published", "", "2026-09-02")).toEqual([]);
});

it("keeps daily and session totals from being added twice", async () => {
  await hot.importDanmuSessionTopMessages("2026-09-01T20:00:00+08:00", "2026-09-01T22:00:00+08:00", [message("same text", 100)]);
  await hot.importDanmuDailyTopMessages("2026-09-01", [message("same text", 120)]);
  const [item] = await hot.getAdminDanmuHotItems("pending", "", "2026-09-01");
  await hot.reviewDanmuHotItem(item.id, "published", item.content, "admin");
  expect((await hot.getPublishedDanmuHotItems("a".repeat(64), "messages"))[0].totalMessageCount).toBe(120);
  await hot.importDanmuDailyTopMessages("2026-09-01", [message("same text", 90)]);
  expect((await hot.getPublishedDanmuHotItems("a".repeat(64), "messages"))[0].totalMessageCount).toBe(100);
});

it("merges daily-only variants, retains dates, and sums the selected day", async () => {
  await hot.importDanmuDailyTopMessages("2026-09-01", [message("original", 10)]);
  await hot.importDanmuDailyTopMessages("2026-09-02", [message("original", 20), message("variant", 5)]);
  const rows = await hot.getAdminDanmuHotItems("pending", "", "2026-09-02");
  const target = rows.find((item) => item.content === "original")!;
  const source = rows.find((item) => item.content === "variant")!;
  await hot.mergeDanmuHotItems(source.id, target.id, "admin");
  const [merged] = await hot.getAdminDanmuHotItems("pending", "", "2026-09-02");
  expect(merged).toMatchObject({ dayMessageCount: 25, totalMessageCount: 35, firstSeenDate: "2026-09-01", lastSeenDate: "2026-09-02" });
  expect(merged.variants).toHaveLength(2);
  await hot.importDanmuDailyTopMessages("2026-09-02", [message("original", 21), message("variant", 6)]);
  expect((await hot.getAdminDanmuHotItems("pending", "", "2026-09-02"))[0].dayMessageCount).toBe(27);
});
