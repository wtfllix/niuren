import { describe, expect, it } from "vitest";
import {
  calculateFinalScore,
  calculateGroupPredictionScore,
  calculateQuarterfinalScore,
  calculateSemifinalScore,
  getCoinTier,
} from "@/lib/prediction-scoring";
import type { GroupPrediction, GroupResult } from "@/lib/shanghai-prediction-types";

const result: GroupResult = { groupId: "b", undefeatedQualifiedTeamId: "edg", secondQualifiedTeamId: "vit" };
const prediction = (undefeatedTeamId: string, qualifiedTeamId: string): GroupPrediction => ({
  groupId: "b", undefeatedTeamId, qualifiedTeamId, updatedAt: "2026-09-08T00:00:00.000Z",
});

describe("Champions Shanghai scoring", () => {
  it.each([
    ["edg", "vit", 3, "perfect", "qualified"],
    ["vit", "edg", 2, "qualified", "qualified"],
    ["edg", "nrg", 2, "perfect", "miss"],
    ["vit", "nrg", 1, "qualified", "miss"],
    ["nrg", "edg", 1, "miss", "qualified"],
    ["nrg", "g2", 0, "miss", "miss"],
  ] as const)("scores %s / %s as %s", (undefeated, qualified, score, undefeatedHit, qualifiedHit) => {
    expect(calculateGroupPredictionScore(prediction(undefeated, qualified), result)).toMatchObject({ score, undefeatedHit, qualifiedHit });
  });

  it("scores all four perfect groups as 12", () => {
    expect(Array.from({ length: 4 }, () => calculateGroupPredictionScore(prediction("edg", "vit"), result).score)
      .reduce((total, score) => total + score, 0)).toBe(12);
  });

  it("scores quarterfinal, semifinal, and final predictions", () => {
    expect(calculateQuarterfinalScore(["a", "b", "c", "d"], ["a", "b", "c", "d"])).toBe(8);
    expect(calculateQuarterfinalScore(["a", "x", "y", "z"], ["a", "b", "c", "d"])).toBe(2);
    expect(calculateSemifinalScore(["a", "b"], ["a", "b"])).toBe(6);
    expect(calculateSemifinalScore(["a", "x"], ["a", "b"])).toBe(3);
    expect(calculateFinalScore("a", "a")).toBe(4);
    expect(calculateFinalScore("a", "b")).toBe(0);
  });

  it("has a 30 point maximum", () => {
    const group = calculateGroupPredictionScore(prediction("edg", "vit"), result).score * 4;
    expect(group + calculateQuarterfinalScore(["a", "b", "c", "d"], ["a", "b", "c", "d"])
      + calculateSemifinalScore(["a", "b"], ["a", "b"]) + calculateFinalScore("a", "a")).toBe(30);
  });

  it.each([
    [0, false, "none"],
    [0, true, "bronze"],
    [9, true, "bronze"],
    [10, true, "silver"],
    [17, true, "silver"],
    [18, true, "gold"],
    [26, true, "gold"],
    [27, true, "diamond"],
    [30, true, "diamond"],
  ] as const)("maps %s points with participation=%s to %s", (score, participated, tier) => {
    expect(getCoinTier(score, participated)).toBe(tier);
  });
});
