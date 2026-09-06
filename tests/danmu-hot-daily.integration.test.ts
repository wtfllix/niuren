import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:net";
import EmbeddedPostgres from "embedded-postgres";
import type { Pool } from "pg";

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
afterAll(async () => { await pool?.end(); await Promise.all(clientEnds); global.niurenDatabasePool = undefined; await postgres?.stop(); vi.unstubAllEnvs(); }, 30000);
const message = (content: string, messageCount: number) => ({ content, messageCount, rank: 1 });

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
