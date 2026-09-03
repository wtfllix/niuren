import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const database = vi.hoisted(() => ({ connect: vi.fn(), query: vi.fn() }));
vi.mock("@/lib/database", () => ({
  databaseConfigured: () => true,
  getDatabasePool: () => ({ connect: database.connect, query: database.query }),
}));

import { danmuHotContentId, normalizeDanmuHotContent } from "@/lib/danmu-hot-content";
import { importDanmuSessionTopMessages, mergeDanmuHotItems } from "@/lib/danmu-hot-server";

const sessionMigration = readFileSync("deploy/postgres/010-danmu-hot-session-counts.sql", "utf8");

describe("弹幕热榜内容归一化", () => {
  it("跨天相同文本使用同一稳定 ID", () => {
    expect(normalizeDanmuHotContent("  牛人　出事了  ")).toBe("牛人 出事了");
    expect(danmuHotContentId("  牛人　出事了  ")).toBe(danmuHotContentId("牛人 出事了"));
    expect(danmuHotContentId("牛人，出事了")).not.toBe(danmuHotContentId("牛人出事了"));
  });
});

describe("场次 Top 50 快照", () => {
  beforeEach(() => {
    vi.stubEnv("DANMU_HOT_RANKING_ENABLED", "true");
    const query = vi.fn(async (sql: string) => {
      if (sql.startsWith("SELECT item_id")) return { rows: [] };
      return { rows: [] };
    });
    database.connect.mockResolvedValue({ query, release: vi.fn() });
  });

  afterEach(() => vi.unstubAllEnvs());

  it("以文本和场次开始时间为唯一快照并在重复采集时覆盖次数", async () => {
    const startedAt = "2026-09-02T23:30:00+08:00";
    const endedAt = "2026-09-03T01:15:00+08:00";
    const result = await importDanmuSessionTopMessages(startedAt, endedAt, [
      { rank: 1, content: "牛人出事了", messageCount: 120 },
    ]);
    expect(result).toEqual({ imported: 1, sessionStartedAt: new Date(startedAt).toISOString() });
    const client = await database.connect.mock.results[0]?.value;
    const legacyCleanup = client.query.mock.calls.find(([sql]: [string]) => sql.includes("is_legacy_daily = TRUE"));
    expect(legacyCleanup?.[0]).toContain("AT TIME ZONE 'Asia/Shanghai'");
    expect(legacyCleanup?.[1]).toEqual(["2026-09-02", "2026-09-03"]);
    const sessionCall = client.query.mock.calls.find(([sql]: [string]) => sql.includes("INSERT INTO danmu_hot_session_counts"));
    expect(sessionCall?.[0]).toContain("ON CONFLICT (variant_id, session_started_at) DO UPDATE");
    expect(sessionCall?.[0]).toContain("message_count = EXCLUDED.message_count");
    expect(sessionCall?.[1]).toEqual([danmuHotContentId("牛人出事了"), new Date(startedAt), 120, 1]);
    const itemCall = client.query.mock.calls.find(([sql]: [string]) => sql.includes("INSERT INTO danmu_hot_items"));
    expect(itemCall?.[1]).toEqual([danmuHotContentId("牛人出事了"), "牛人出事了", "2026-09-02"]);
    expect(client.query).toHaveBeenCalledWith("COMMIT");
  });

  it("拒绝无效的场次开始时间", async () => {
    await expect(importDanmuSessionTopMessages("不是时间", null, [
      { rank: 1, content: "牛人出事了", messageCount: 120 },
    ])).rejects.toThrow("场次开始时间无效");
  });

  it("迁移标记旧日榜，以便真实场次写入时清理重叠伪场次", () => {
    expect(sessionMigration).toContain("is_legacy_daily BOOLEAN NOT NULL DEFAULT FALSE");
    expect(sessionMigration).toContain("ADD COLUMN IF NOT EXISTS is_legacy_daily");
    expect(sessionMigration).toContain("source_rank, is_legacy_daily");
    expect(sessionMigration).toContain("source_rank, TRUE");
  });

  it("合并条目时按上海日期重算首次和最近出现日期", async () => {
    const query = vi.fn(async (sql: string) => {
      if (sql.startsWith("SELECT id FROM danmu_hot_items")) return { rows: [{ id: "source" }, { id: "target" }] };
      if (sql.startsWith("SELECT COUNT(*)")) return { rows: [{ count: "0" }] };
      return { rows: [] };
    });
    database.connect.mockResolvedValue({ query, release: vi.fn() });

    await mergeDanmuHotItems("source", "target", "reviewer@example.com");

    const dateRefresh = query.mock.calls.find(([sql]: [string]) => sql.includes("MIN((session.session_started_at"));
    expect(dateRefresh?.[0]).toContain("AT TIME ZONE 'Asia/Shanghai'");
  });
});
