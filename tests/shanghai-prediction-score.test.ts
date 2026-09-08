import { describe, expect, it } from "vitest";
import { scoreGroup, type GroupPrediction, type GroupResult } from "@/lib/shanghai-prediction-types";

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
    expect(scoreGroup(prediction(undefeated, qualified), result)).toMatchObject({ score, undefeatedHit, qualifiedHit });
  });
});
