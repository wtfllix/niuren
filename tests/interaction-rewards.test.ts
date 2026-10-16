import { describe, expect, it } from "vitest";
import { interactionRewardRule } from "@/lib/interaction-rewards";
import { consumePointReward } from "@/lib/point-feedback";

describe("interaction reward contract and feedback", () => {
  it("uses event targets, independent rating/comment sources, and Shanghai dates", () => {
    expect(interactionRewardRule("event_rating", "event-a")).toEqual({ amount: 20, referenceId: "event:event-a" });
    expect(interactionRewardRule("event_comment", "event-a")).toEqual({ amount: 20, referenceId: "event:event-a" });
    expect(interactionRewardRule("daily_checkin", "2026-10-10")).toEqual({ amount: 10, referenceId: "day:2026-10-10" });
    expect(() => interactionRewardRule("daily_checkin", "2026-02-30")).toThrow();
    expect(() => interactionRewardRule("event_rating", "")).toThrow();
    expect(interactionRewardRule("niuren_note", "first")).toEqual({ amount: 20, referenceId: "first" });
    expect(() => interactionRewardRule("niuren_note", "123")).toThrow();
    expect(() => interactionRewardRule("niuren_note", "2026-10-10")).toThrow();
  });
  it("only consumes newly confirmed positive awards once per stable ledger id", () => {
    expect(consumePointReward()).toBe(false);
    expect(consumePointReward({ awardedPoints: 0, rewardId: null })).toBe(false);
    expect(consumePointReward({ awardedPoints: 20, rewardId: null })).toBe(false);
    expect(consumePointReward({ awardedPoints: NaN, rewardId: "invalid" })).toBe(false);
    expect(consumePointReward({ awardedPoints: 20, rewardId: "test-ledger-1" })).toBe(true);
    expect(consumePointReward({ awardedPoints: 20, rewardId: "test-ledger-1" })).toBe(false);
  });
});
