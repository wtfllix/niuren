import { describe, expect, it } from "vitest";
import { blindContestants, bracketContestants, seededShuffle } from "@/lib/games";

describe("社交小游戏随机顺序", () => {
  const ids = ["a", "b", "c", "d", "e", "f", "g", "h", "i"];

  it("同一个种子始终生成相同顺序", () => {
    expect(seededShuffle(ids, "same-seed")).toEqual(seededShuffle(ids, "same-seed"));
  });

  it("随机排序不会丢失或重复人物", () => {
    expect([...seededShuffle(ids, "test")].sort()).toEqual([...ids].sort());
  });

  it("盲排抽五位，冠军赛最多抽八位", () => {
    expect(blindContestants(ids, "blind")).toHaveLength(5);
    expect(bracketContestants(ids, "bracket")).toHaveLength(8);
  });
});
