import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const database = vi.hoisted(() => ({ connect: vi.fn(), query: vi.fn() }));
vi.mock("@/lib/database", () => ({
  databaseConfigured: () => true,
  getDatabasePool: () => ({ connect: database.connect, query: database.query }),
}));

import { danmuHotContentId, normalizeDanmuHotContent } from "@/lib/danmu-hot-content";
import { importDanmuTopMessages } from "@/lib/danmu-hot-server";

describe("弹幕热榜内容归一化", () => {
  it("跨天相同文本使用同一稳定 ID", () => {
    expect(normalizeDanmuHotContent("  牛人　出事了  ")).toBe("牛人 出事了");
    expect(danmuHotContentId("  牛人　出事了  ")).toBe(danmuHotContentId("牛人 出事了"));
    expect(danmuHotContentId("牛人，出事了")).not.toBe(danmuHotContentId("牛人出事了"));
  });
});

describe("每日 Top 50 快照", () => {
  beforeEach(() => {
    vi.stubEnv("DANMU_HOT_RANKING_ENABLED", "true");
    const query = vi.fn(async (sql: string) => {
      if (sql.startsWith("SELECT item_id")) return { rows: [] };
      return { rows: [] };
    });
    database.connect.mockResolvedValue({ query, release: vi.fn() });
  });

  afterEach(() => vi.unstubAllEnvs());

  it("以文本和日期为唯一快照并在重复采集时覆盖次数", async () => {
    const result = await importDanmuTopMessages("2026-09-02", [
      { rank: 1, content: "牛人出事了", messageCount: 120 },
    ]);
    expect(result).toEqual({ imported: 1, date: "2026-09-02" });
    const client = await database.connect.mock.results[0]?.value;
    const dailyCall = client.query.mock.calls.find(([sql]: [string]) => sql.includes("INSERT INTO danmu_hot_daily_counts"));
    expect(dailyCall?.[0]).toContain("ON CONFLICT (variant_id, observed_date) DO UPDATE");
    expect(dailyCall?.[0]).toContain("message_count = EXCLUDED.message_count");
    expect(dailyCall?.[1]).toEqual([danmuHotContentId("牛人出事了"), "2026-09-02", 120, 1]);
    expect(client.query).toHaveBeenCalledWith("COMMIT");
  });
});
