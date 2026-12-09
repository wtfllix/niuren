import { describe, expect, it } from "vitest";
import {
  deriveHomeRecentEvents,
  homeRecentEvents,
  timelineEvents,
  type ResolvedTimelineEvent,
} from "@/lib/timeline-events";

function makeEvent(overrides: Partial<ResolvedTimelineEvent> & Pick<ResolvedTimelineEvent, "id" | "date" | "title">): ResolvedTimelineEvent {
  return {
    summary: `${overrides.title} 简介`,
    participants: [],
    tags: [],
    timelinePhoto: "/images/events/placeholder.png",
    videoIds: [],
    sources: [],
    videos: [],
    ...overrides,
  };
}

describe("homeRecentEvents derivation", () => {
  it("keeps global timelineEvents ascending while deriving top 3 descending", () => {
    for (let i = 1; i < timelineEvents.length; i += 1) {
      expect(timelineEvents[i - 1].date <= timelineEvents[i].date).toBe(true);
    }

    expect(homeRecentEvents).toHaveLength(Math.min(3, timelineEvents.length));
    for (let i = 1; i < homeRecentEvents.length; i += 1) {
      expect(homeRecentEvents[i - 1].date >= homeRecentEvents[i].date).toBe(true);
    }
    expect(homeRecentEvents[0].id).toBe(timelineEvents[timelineEvents.length - 1].id);
  });

  it("reflects added, modified, deleted, and location-less events without mutating input", () => {
    const base = [
      makeEvent({ id: "event_01", date: "2025-01-01", title: "旧活动", location: "成都" }),
      makeEvent({ id: "event_02", date: "2026-03-10", title: "春季出行" }),
      makeEvent({ id: "event_03", date: "2026-06-15", title: "夏日海边", location: "厦门" }),
      makeEvent({ id: "event_04", date: "2026-11-20", title: "无地点活动" }),
    ];
    const snapshot = base.map((e) => e.id);

    const recent = deriveHomeRecentEvents(base);
    expect(recent.map((e) => e.id)).toEqual(["event_04", "event_03", "event_02"]);
    expect(recent[0].location).toBeUndefined();
    expect(base.map((e) => e.id)).toEqual(snapshot);

    // 新增事件自动置顶
    const added = [
      ...base,
      makeEvent({ id: "event_05", date: "2026-12-01", title: "冬日新行程", location: "哈尔滨" }),
    ];
    expect(deriveHomeRecentEvents(added).map((e) => e.id)).toEqual(["event_05", "event_04", "event_03"]);

    // 修改标题后自动同步
    const modified = added.map((e) => (e.id === "event_05" ? { ...e, title: "冬日新行程（已更新）" } : e));
    expect(deriveHomeRecentEvents(modified)[0].title).toBe("冬日新行程（已更新）");

    // 删除最新事件后自动回退补齐
    const deleted = modified.filter((e) => e.id !== "event_05");
    expect(deriveHomeRecentEvents(deleted).map((e) => e.id)).toEqual(["event_04", "event_03", "event_02"]);
  });
});
