import { describe, expect, it } from "vitest";
import {
  getBeijingWeekIndex,
  getBeijingWeekKey,
  getNextBeijingMondayMs,
  isEligibleWeeklyVideo,
  pickWeeklyVideo,
} from "@/lib/weekly-pick";
import type { Video } from "@/lib/types";

function makeVideo(index: number, overrides: Partial<Video> = {}): Video {
  const suffix = String(index).padStart(4, "0");
  const bvid = `BV1ab4y1L${suffix.slice(-4)}`;
  return {
    id: `video_test_${suffix}`,
    bvid,
    title: `测试视频 ${index}`,
    date: "2026-06-01",
    bilibiliUrl: `https://www.bilibili.com/video/${bvid}`,
    sourceLabel: "Bilibili",
    coverImage: `/images/videos/test-${suffix}/cover.jpg`,
    ...overrides,
  };
}

describe("weekly-pick", () => {
  it("flips week key and index exactly at Beijing Monday 00:00:00", () => {
    const sundayEnd = new Date("2026-12-06T23:59:59+08:00");
    const mondayStart = new Date("2026-12-07T00:00:00+08:00");
    const sundayNext = new Date("2026-12-13T23:59:59+08:00");
    const mondayNext = new Date("2026-12-14T00:00:00+08:00");

    expect(getBeijingWeekKey(sundayEnd)).toBe("2026-11-30");
    expect(getBeijingWeekKey(mondayStart)).toBe("2026-12-07");
    expect(getBeijingWeekKey(sundayNext)).toBe("2026-12-07");
    expect(getBeijingWeekKey(mondayNext)).toBe("2026-12-14");

    expect(getBeijingWeekIndex(mondayStart)).toBe(getBeijingWeekIndex(sundayEnd) + 1);
    expect(getBeijingWeekIndex(mondayNext)).toBe(getBeijingWeekIndex(mondayStart) + 1);
  });

  it("handles cross-year week boundaries cleanly in Beijing time", () => {
    // 2026-12-28 is Monday; 2027-01-03 is Sunday; 2027-01-04 is Monday
    const dec31 = new Date("2026-12-31T23:59:59+08:00");
    const jan1 = new Date("2027-01-01T00:00:00+08:00");
    const jan3 = new Date("2027-01-03T23:59:59+08:00");
    const jan4 = new Date("2027-01-04T00:00:00+08:00");

    expect(getBeijingWeekKey(dec31)).toBe("2026-12-28");
    expect(getBeijingWeekKey(jan1)).toBe("2026-12-28");
    expect(getBeijingWeekKey(jan3)).toBe("2026-12-28");
    expect(getBeijingWeekKey(jan4)).toBe("2027-01-04");
    expect(getBeijingWeekIndex(jan4)).toBe(getBeijingWeekIndex(jan3) + 1);
  });

  it("computes the next Beijing Monday 00:00:00 boundary accurately", () => {
    const midWeek = new Date("2026-12-09T15:30:00+08:00");
    const nextMondayMs = getNextBeijingMondayMs(midWeek);
    expect(new Date(nextMondayMs).toISOString()).toBe(new Date("2026-12-14T00:00:00+08:00").toISOString());
  });

  it("degrades safely when candidate pool is empty or has a single eligible video", () => {
    expect(pickWeeklyVideo([], new Date("2026-12-07T12:00:00+08:00"))).toBeNull();

    const single = [makeVideo(1)];
    const w1 = pickWeeklyVideo(single, new Date("2026-12-07T12:00:00+08:00"));
    const w2 = pickWeeklyVideo(single, new Date("2026-12-14T12:00:00+08:00"));
    expect(w1?.video.id).toBe(single[0].id);
    expect(w2?.video.id).toBe(single[0].id);
  });

  it("excludes videos without valid cover or valid Bilibili HTTPS URL", () => {
    const valid = makeVideo(1);
    const noCover = makeVideo(2, { coverImage: undefined });
    const badCover = makeVideo(3, { coverImage: "https://example.com/a.jpg" });
    const badHost = makeVideo(4, { bilibiliUrl: "https://example.com/video/BV1ab4y1L0004" });
    const httpUrl = makeVideo(5, { bilibiliUrl: "http://www.bilibili.com/video/BV1ab4y1L0005" });
    const emptyTitle = makeVideo(6, { title: "   " });

    expect(isEligibleWeeklyVideo(valid)).toBe(true);
    expect(isEligibleWeeklyVideo(noCover)).toBe(false);
    expect(isEligibleWeeklyVideo(badCover)).toBe(false);
    expect(isEligibleWeeklyVideo(badHost)).toBe(false);
    expect(isEligibleWeeklyVideo(httpUrl)).toBe(false);
    expect(isEligibleWeeklyVideo(emptyTitle)).toBe(false);

    const pick = pickWeeklyVideo(
      [noCover, badCover, badHost, httpUrl, emptyTitle, valid],
      new Date("2026-12-07T12:00:00+08:00"),
    );
    expect(pick?.video.id).toBe(valid.id);
  });

  it("returns the exact same video for all timestamps within the same Beijing week and independent of input order", () => {
    const pool = Array.from({ length: 25 }, (_, i) => makeVideo(i + 1));
    const reversedPool = [...pool].reverse();

    const monday = pickWeeklyVideo(pool, new Date("2026-12-07T00:00:00+08:00"));
    const thursday = pickWeeklyVideo(pool, new Date("2026-12-10T18:45:00+08:00"));
    const sunday = pickWeeklyVideo(reversedPool, new Date("2026-12-13T23:59:59+08:00"));

    expect(monday).not.toBeNull();
    expect(thursday).toEqual(monday);
    expect(sunday).toEqual(monday);
  });

  it("never repeats adjacent weeks for 2-video pool across 60 consecutive weeks including year boundaries", () => {
    const pair = [makeVideo(1), makeVideo(2)];
    let previousId: string | null = null;
    for (let week = 0; week < 60; week += 1) {
      const date = new Date(Date.UTC(2026, 0, 5 + week * 7, 4, 0, 0));
      const pick = pickWeeklyVideo(pair, date);
      expect(pick).not.toBeNull();
      if (previousId !== null) {
        expect(pick!.video.id).not.toBe(previousId);
      }
      previousId = pick!.video.id;
    }
  });

  it("never repeats adjacent weeks across cycle boundaries for pools of size 3, 5, and 12 over 120 weeks", () => {
    for (const poolSize of [3, 5, 12]) {
      const pool = Array.from({ length: poolSize }, (_, i) => makeVideo(i + 1));
      let previousId: string | null = null;
      for (let week = 0; week < 120; week += 1) {
        const date = new Date(Date.UTC(2025, 0, 6 + week * 7, 4, 0, 0));
        const pick = pickWeeklyVideo(pool, date);
        expect(pick).not.toBeNull();
        if (previousId !== null) {
          expect(pick!.video.id).not.toBe(previousId);
        }
        previousId = pick!.video.id;
      }
    }
  });
});
