import { describe, expect, it } from "vitest";
import { formatDate } from "@/lib/format";
import {
  pickNextTimelineVideo,
  pickTimelineVideo,
  timeMachineNodeName,
  timeMachineSecondsLeft,
  timelineVideoTargets,
} from "@/lib/timeline-time-machine";
import { timelineEvents } from "@/lib/timeline-events";
import type { ResolvedTimelineEvent } from "@/lib/timeline-events";

const baseVideo = (id: string) => ({
  id,
  title: id,
  date: "2024-01-01",
  bvid: "BV1234567890",
  bilibiliUrl: "https://www.bilibili.com/video/BV1234567890",
  coverImage: `/images/videos/${id}/cover.jpg`,
});
const video = (id: string, overrides: Partial<ReturnType<typeof baseVideo>> = {}) => ({ ...baseVideo(id), ...overrides });
const event = (id: string, videos: ReturnType<typeof video>[], overrides: Partial<ResolvedTimelineEvent> = {}) => ({
  id,
  title: `节点 ${id}`,
  date: "2024-01-04",
  videos,
  ...overrides,
} as ResolvedTimelineEvent);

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
  it("carries the cover, title, date and link of the very same video", () => {
    const source = video("first", {
      title: "真实视频标题",
      date: "2024-06-08",
      bilibiliUrl: "https://www.bilibili.com/video/BV1234567890?p=2",
    });
    const [target] = timelineVideoTargets([event("node", [source], { title: "Yamzzi · 初次相遇", date: "2024-06-08" })]);
    expect(target).toEqual({
      videoId: source.id,
      bilibiliUrl: source.bilibiliUrl,
      title: source.title,
      date: source.date,
      coverImage: source.coverImage,
      nodeId: "node",
      nodeTitle: "Yamzzi · 初次相遇",
      nodeDate: "2024-06-08",
    });
  });
  it("keeps the node that first introduced a shared video", () => {
    const shared = video("shared");
    const targets = timelineVideoTargets([event("later", [shared], { title: "后一个节点" }), event("earlier", [shared], { title: "前一个节点" })]);
    expect(targets).toHaveLength(1);
    expect(targets[0].nodeId).toBe("later");
  });
  it("falls back to a placeholder cover instead of an unsafe or missing path", () => {
    const targets = timelineVideoTargets([event("one", [
      video("remote", { coverImage: "https://evil.test/cover.jpg" }),
      video("traversal", { coverImage: "/images/../secret/cover.jpg" }),
      video("missing", { coverImage: undefined }),
    ])]);
    expect(targets.map((target) => target.coverImage)).toEqual([null, null, null]);
    expect(targets).toHaveLength(3);
  });
  it("excludes absent, invalid, unsafe, mismatched and duplicate videos", () => {
    const invalid = [
      { ...video("bad"), bilibiliUrl: "bad" },
      { ...video("http"), bilibiliUrl: "http://www.bilibili.com/video/BV1234567890" },
      { ...video("host"), bilibiliUrl: "https://bilibili.com.evil.test/video/BV1234567890" },
      { ...video("mismatch"), bvid: "BV0987654321" },
      { ...video("title"), title: " " },
      { ...video("date"), date: "2024/01/01" },
    ];
    const targets = timelineVideoTargets([event("empty", []), event("one", [...invalid, video("first")]), event("two", [video("first")])]);
    expect(targets.map((target) => target.videoId)).toEqual(["first"]);
  });
  it("drops videos whose node has no usable name or date", () => {
    const targets = timelineVideoTargets([
      event("no-title", [video("first")], { title: "  " }),
      event("bad-date", [video("second")], { date: "not-a-date" }),
    ]);
    expect(targets).toEqual([]);
  });
  it("labels arrivals with the node name, or its date when unnamed", () => {
    expect(timeMachineNodeName({ title: "虎牙三小只 · 成都行", date: "2024-01-04" })).toBe("虎牙三小只 · 成都行");
    expect(timeMachineNodeName({ title: "  ", date: "2024-01-04" })).toBe(formatDate("2024-01-04"));
    expect(timeMachineNodeName({ date: "2024-01-04" })).toBe(formatDate("2024-01-04"));
  });
  it("turns the remaining milliseconds into a clamped countdown", () => {
    expect(timeMachineSecondsLeft(3000)).toBe(3);
    expect(timeMachineSecondsLeft(2999)).toBe(3);
    expect(timeMachineSecondsLeft(2001)).toBe(3);
    expect(timeMachineSecondsLeft(2000)).toBe(2);
    expect(timeMachineSecondsLeft(1)).toBe(1);
    expect(timeMachineSecondsLeft(0)).toBe(0);
    expect(timeMachineSecondsLeft(-50)).toBe(0);
    expect(timeMachineSecondsLeft(Number.NaN)).toBe(0);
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
  it("rides every video once before the session cycle restarts", () => {
    const targets = timelineVideoTargets([event("one", [video("a"), video("b"), video("c")])]);
    const session = { seen: new Set<string>() };
    const picks: string[] = [];
    let previous: string | undefined;
    for (let i = 0; i < 4; i++) {
      const picked = pickNextTimelineVideo(targets, session, previous, () => 0)!;
      picks.push(picked.videoId);
      previous = picked.videoId;
    }
    expect(picks).toEqual(["a", "b", "c", "a"]);
  });
  it("keeps the newest cycle away from the video that just played", () => {
    const targets = timelineVideoTargets([event("one", [video("a"), video("b")])]);
    const session = { seen: new Set<string>() };
    let previous: string | undefined;
    for (let i = 0; i < 12; i++) {
      previous = pickNextTimelineVideo(targets, session, previous, () => 0)!.videoId;
    }
    const restarted = { seen: new Set(["a", "b"]) };
    expect(pickNextTimelineVideo(targets, restarted, "b", () => 0)!.videoId).toBe("a");
  });
  it("allows a repeated video when it is the only candidate", () => {
    const targets = timelineVideoTargets([event("one", [video("only")])]);
    const session = { seen: new Set<string>() };
    expect(pickNextTimelineVideo(targets, session, "only", () => 0)!.videoId).toBe("only");
    expect(pickNextTimelineVideo(targets, session, "only", () => 0)!.videoId).toBe("only");
    expect(session.seen.size).toBe(1);
  });
  it("never repeats back to back across a long real-inventory session", () => {
    const targets = timelineVideoTargets(timelineEvents);
    const session = { seen: new Set<string>() };
    const counts = new Map<string, number>();
    let previous: string | undefined;
    for (let i = 0; i < 40; i++) {
      const picked = pickNextTimelineVideo(targets, session, previous)!;
      expect(picked.videoId).not.toBe(previous);
      counts.set(picked.videoId, (counts.get(picked.videoId) ?? 0) + 1);
      previous = picked.videoId;
    }
    expect(Math.max(...counts.values())).toBeLessThanOrEqual(2);
  });
  it("uses the full existing timeline inventory", () => {
    const targets = timelineVideoTargets(timelineEvents);
    expect(targets.length).toBeGreaterThan(1);
    expect(targets.length).toBe(new Set(timelineEvents.flatMap((item) => item.videos.map((v) => v.id))).size);
    for (const target of targets) {
      expect(target.title.trim()).not.toBe("");
      expect(target.nodeTitle.trim()).not.toBe("");
      expect(new Date(`${target.date}T00:00:00+08:00`).toString()).not.toBe("Invalid Date");
    }
  });
});
