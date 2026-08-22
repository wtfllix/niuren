import { describe, expect, it } from "vitest";
import { emptyRatingSummary } from "@/lib/rating-types";

describe("五星评分", () => {
  it("没有评分时返回完整的五档空分布", () => {
    expect(emptyRatingSummary("person-a")).toEqual({
      personId: "person-a",
      average: 0,
      count: 0,
      distribution: [0, 0, 0, 0, 0],
      viewerScore: null,
    });
  });
});
