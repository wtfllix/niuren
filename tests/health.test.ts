import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const database = vi.hoisted(() => ({
  query: vi.fn(),
}));

vi.mock("@/lib/database", () => ({
  getDatabasePool: () => ({ query: database.query }),
}));

vi.mock("@/lib/runtime-config", () => ({
  runtimeConfigurationErrors: () => [],
}));

import { GET } from "@/app/health/route";

describe("健康检查", () => {
  beforeEach(() => {
    database.query.mockReset();
    vi.stubEnv("NIUREN_NOTES_ENABLED", "true");
    vi.stubEnv("COMMENTS_ENABLED", "true");
    vi.stubEnv("RATINGS_ENABLED", "true");
    vi.stubEnv("DANMU_HOT_RANKING_ENABLED", "true");
    vi.stubEnv("AUTH_ENABLED", "true");
  });

  afterEach(() => vi.unstubAllEnvs());

  it("数据库和点赞迁移就绪时返回成功", async () => {
    database.query.mockResolvedValue({ rows: [{ schema_ready: true, ready: "true" }] });

    const response = await GET();

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ status: "ok" });
    expect(database.query).toHaveBeenCalledWith(
      expect.stringContaining("niuren_note_likes"),
      [true, true, true, true, true],
    );
  });

  it("便利贴开启但点赞迁移缺失时阻止上线", async () => {
    database.query.mockResolvedValue({ rows: [{ schema_ready: false }] });

    const response = await GET();

    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ database: "migration-required" });
  });

  it("数据库不可访问时返回 503 且记录错误", async () => {
    const error = new Error("connection refused");
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    database.query.mockRejectedValue(error);

    const response = await GET();

    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ database: "unavailable" });
    expect(consoleError).toHaveBeenCalledWith("[health] Database health check failed.", error);
    consoleError.mockRestore();
  });
  it("排行榜迁移不完整时阻止上线", async () => {
    database.query.mockResolvedValueOnce({ rows: [{ schema_ready: true }] });
    database.query.mockResolvedValueOnce({ rows: [{ ready: "false" }] });
    expect((await GET()).status).toBe(503);
  });

});
