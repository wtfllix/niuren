import { describe, expect, it } from "vitest";
import { companionSafeInteger, eligibleCompanionSeconds, splitCompanionInterval } from "@/lib/companion/accounting";
import { companionAuthorityStatus } from "@/lib/companion/live-status";
import type { DanmuRoomLiveStatus } from "@/lib/danmu/types";

describe("companion whole-second accounting", () => {
  const start = new Date("2026-10-10T04:00:00Z");
  it.each([0, 30, 75, 75.001, 120])("bounds a %s second gap", (gap) => {
    expect(eligibleCompanionSeconds(start, "live", "live", new Date(+start + gap * 1000)))
      .toBe(gap > 0 && gap <= 75 ? Math.floor(gap) : 0);
  });
  it("floors fractions and never counts backwards", () => {
    expect(eligibleCompanionSeconds(start, "live", "live", new Date(+start + 30_999))).toBe(30);
    expect(eligibleCompanionSeconds(start, "live", "live", new Date(+start - 1000))).toBe(0);
  });
  it.each(["offline", "unknown"] as const)("does not count a %s boundary", (status) => {
    expect(eligibleCompanionSeconds(start, status, "live", new Date(+start + 30_000))).toBe(0);
    expect(eligibleCompanionSeconds(start, "live", status, new Date(+start + 30_000))).toBe(0);
  });
  it("keeps seconds remainder independent of historical totals", () => {
    expect(splitCompanionInterval(start, 75, 0)).toMatchObject({ remainder: 15, earnedPoints: 1 });
    expect(splitCompanionInterval(start, 30, 45)).toMatchObject({ remainder: 15, earnedPoints: 1 });
    expect(splitCompanionInterval(start, 75, 45)).toMatchObject({ remainder: 0, earnedPoints: 2 });
  });
  it("splits Shanghai midnight and awards the threshold on the next day", () => {
    expect(splitCompanionInterval(new Date("2026-10-10T23:59:45+08:00"), 30, 30)).toEqual({
      remainder: 0, earnedPoints: 1, daily: [
        { date: "2026-10-10", seconds: 15, points: 0 },
        { date: "2026-10-11", seconds: 15, points: 1 },
      ],
    });
  });
  it("assigns a point reached exactly at midnight to the new day", () => {
    expect(splitCompanionInterval(new Date("2026-12-31T23:59:45+08:00"), 15, 45)).toEqual({
      remainder: 0, earnedPoints: 1, daily: [
        { date: "2026-12-31", seconds: 15, points: 0 },
        { date: "2027-01-01", seconds: 0, points: 1 },
      ],
    });
  });
  it("does not lose a whole second when the cursor has milliseconds", () => {
    const split = splitCompanionInterval(new Date("2026-10-10T23:59:59.500+08:00"), 30, 0);
    expect(split.daily.reduce((sum, day) => sum + day.seconds, 0)).toBe(30);
    expect(split.daily).toEqual([{ date: "2026-10-11", seconds: 30, points: 0 }]);
  });
  it("rejects unsafe BIGINT counters instead of rounding them", () => {
    expect(companionSafeInteger("9007199254740991")).toBe(Number.MAX_SAFE_INTEGER);
    expect(() => companionSafeInteger("9007199254740993")).toThrow();
    expect(() => companionSafeInteger(-1)).toThrow();
  });
});

describe("authority validity at database settlement time", () => {
  const now = new Date("2026-10-10T04:00:00Z");
  const authority: DanmuRoomLiveStatus = {
    roomId: "12345678-1234-4234-8234-123456789012", externalRoomId: "116864", status: "live",
    observedAt: new Date(+now - 1000).toISOString(), validUntil: new Date(+now + 1000).toISOString(),
    liveStartedAt: null, source: "m.huya.com:HNF_GLOBAL_INIT",
  };
  it("downgrades expired, missing, future-observed, and wrong-room authorities", () => {
    expect(companionAuthorityStatus(authority, now)).toBe("live");
    for (const value of [null, { ...authority, validUntil: now.toISOString() },
      { ...authority, observedAt: new Date(+now + 500).toISOString() }, { ...authority, externalRoomId: "other" }]) {
      expect(companionAuthorityStatus(value, now)).toBe("unknown");
    }
  });
});
