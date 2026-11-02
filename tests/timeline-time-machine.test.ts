import { describe, expect, it } from "vitest";
import { timelineVideoTargets, pickTimelineVideo } from "@/lib/timeline-time-machine";
import { timelineEvents } from "@/lib/timeline-events";
import type { ResolvedTimelineEvent } from "@/lib/timeline-events";

const video = (id: string) => ({ id, title: id, date: "2024-01-01", bvid: "BV1234567890", bilibiliUrl: "https://www.bilibili.com/video/BV1234567890" });
const event = (id: string, videos: ReturnType<typeof video>[]) => ({ id, videos } as ResolvedTimelineEvent);

describe("timeline time machine", () => {
  it("handles empty and single-video histories", () => {
    expect(timelineVideoTargets([])).toEqual([]);
    expect(pickTimelineVideo([])).toBeNull();
    const targets = timelineVideoTargets([event("one", [video("first")])]);
    expect(pickTimelineVideo(targets, "first")).toEqual(targets[0]);
  });
  it("gives each video on the same day an independent chance", () => {
    const targets = timelineVideoTargets([event("one", [video("first"), video("second")]), event("two", [video("third")])]);
    expect([0, .34, .99].map((random) => pickTimelineVideo(targets, undefined, () => random)?.videoId)).toEqual(["first", "second", "third"]);
    expect(pickTimelineVideo(targets, "second", () => .5)?.videoId).toBe("third");
  });
  it("excludes absent, invalid, unsafe, mismatched and duplicate videos", () => {
    const invalid = [
      { ...video("bad"), bilibiliUrl: "bad" },
      { ...video("http"), bilibiliUrl: "http://www.bilibili.com/video/BV1234567890" },
      { ...video("host"), bilibiliUrl: "https://bilibili.com.evil.test/video/BV1234567890" },
      { ...video("mismatch"), bvid: "BV0987654321" },
      { ...video("title"), title: " " },
    ];
    const targets = timelineVideoTargets([event("empty", []), event("one", [...invalid, video("first")]), event("two", [video("first")])]);
    expect(targets).toEqual([{ videoId: "first", bilibiliUrl: video("first").bilibiliUrl }]);
  });
  it("never immediately repeats when alternatives exist", () => {
    const targets = timelineVideoTargets([event("one", [video("first"), video("second")])]);
    let previous: string | undefined;
    for (let i = 0; i < 20; i++) {
      const picked = pickTimelineVideo(targets, previous)!;
      expect(picked.videoId).not.toBe(previous);
      previous = picked.videoId;
    }
  });
  it("preserves the original Bilibili destination including page parameters", () => {
    const original = { ...video("first"), bilibiliUrl: video("first").bilibiliUrl + "?p=2" };
    const target = pickTimelineVideo(timelineVideoTargets([event("one", [original])]));
    expect(target?.bilibiliUrl).toBe(original.bilibiliUrl);
  });
  it("uses the full existing timeline inventory", () => {
    const targets = timelineVideoTargets(timelineEvents);
    expect(targets.length).toBeGreaterThan(1);
    expect(targets.length).toBe(new Set(timelineEvents.flatMap((item) => item.videos.map((v) => v.id))).size);
  });
});
