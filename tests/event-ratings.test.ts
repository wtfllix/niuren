import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const database = vi.hoisted(() => ({ query: vi.fn() }));

vi.mock("@/lib/database", () => ({
  databaseConfigured: () => true,
  getDatabasePool: () => ({ query: database.query }),
}));

import { getEventRatingSummary } from "@/lib/event-rating-server";

describe("行程节点评分", () => {
  beforeEach(() => {
    database.query.mockReset();
    vi.stubEnv("RATINGS_ENABLED", "true");
  });

  afterEach(() => vi.unstubAllEnvs());

  it("返回事件聚合分数和当前设备评分", async () => {
    database.query
      .mockResolvedValueOnce({ rows: [{
        event_id: "event_demo_001",
        rating_count: 3,
        rating_sum: 13,
        star_1: 0,
        star_2: 0,
        star_3: 1,
        star_4: 0,
        star_5: 2,
      }] })
      .mockResolvedValueOnce({ rows: [{ score: 5 }] });

    const summary = await getEventRatingSummary("event_demo_001", "d".repeat(64));

    expect(summary).toEqual({
      personId: "event_demo_001",
      count: 3,
      average: 4.3,
      distribution: [0, 0, 1, 0, 2],
      viewerScore: 5,
    });
    expect(database.query).toHaveBeenCalledWith(
      expect.stringContaining("FROM event_rating_aggregates"),
      ["event_demo_001"],
    );
  });
});
