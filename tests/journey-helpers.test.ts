import { describe, expect, it } from "vitest";
import { createJourneyArtworkMap } from "@/lib/journey-artworks";
import {
  computeJourneyYearBounds,
  extractEventSummaryParagraphs,
  formatChapterNumber,
  groupEventsByYear,
  resolveInitialChapterIndex,
} from "@/lib/journey-helpers";
import type { ResolvedTimelineEvent } from "@/lib/timeline-events";

function mockEvent(overrides: Partial<ResolvedTimelineEvent> & { id: string; date: string; title: string }): ResolvedTimelineEvent {
  return {
    participants: [],
    summary: overrides.title,
    tags: [],
    timelinePhoto: "/images/events/mock.png",
    videoIds: [],
    sources: [],
    videos: [],
    ...overrides,
  };
}

describe("journey helpers and artwork config", () => {
  it("maps main-branch artwork fields to Journey V2 presentation data", () => {
    const artworks = createJourneyArtworkMap([{
      id: "event_mtenmsde",
      journeyArtwork: "/images/journey/events/event_mtenmsde/scene.webp",
      journeyThumbnail: "/images/journey/events/event_mtenmsde/thumbnail.webp",
      journeyFocus: {
        desktop: "100% 50%",
        mobile: "74% 24%",
        thumbnail: "72% 50%",
      },
    }]);
    expect(artworks.event_mtenmsde).toMatchObject({
      sceneImage: "/images/journey/events/event_mtenmsde/scene.webp",
      thumbnailImage: "/images/journey/events/event_mtenmsde/thumbnail.webp",
      objectPosition: "100% 50%",
      mobileObjectPosition: "74% 24%",
      thumbnailPosition: "72% 50%",
      textTheme: "dark",
      scrim: "subtle",
    });
  });

  it("omits events with no dedicated artwork or focus configuration", () => {
    expect(createJourneyArtworkMap([{ id: "event_plain" }])).toEqual({});
  });

  it("resolves initial chapter index with graceful fallback for invalid IDs", () => {
    const events = [
      mockEvent({ id: "event_a", date: "2024-01-02", title: "A" }),
      mockEvent({ id: "event_b", date: "2025-05-01", title: "B" }),
      mockEvent({ id: "event_c", date: "2026-11-20", title: "C" }),
    ];
    expect(resolveInitialChapterIndex(events, null)).toBe(0);
    expect(resolveInitialChapterIndex(events, "event_b")).toBe(1);
    expect(resolveInitialChapterIndex(events, "event_nonexistent")).toBe(0);
  });

  it("hides duplicate summary when it equals the event title and splits paragraphs otherwise", () => {
    expect(extractEventSummaryParagraphs("太古里之行", "太古里之行")).toEqual([]);
    expect(extractEventSummaryParagraphs("第一段\n\n第二段", "太古里之行")).toEqual([
      "第一段",
      "第二段",
    ]);
  });

  it("computes dynamic year bounds and year groups from events", () => {
    const events = [
      mockEvent({ id: "event_1", date: "2024-01-02", title: "A" }),
      mockEvent({ id: "event_2", date: "2024-08-10", title: "B" }),
      mockEvent({ id: "event_3", date: "2026-11-20", title: "C" }),
    ];
    expect(computeJourneyYearBounds(events)).toEqual({
      startYear: "2024",
      endYear: "2026",
    });
    const groups = groupEventsByYear(events);
    expect(groups.map((g) => [g.year, g.items.length])).toEqual([
      ["2024", 2],
      ["2026", 1],
    ]);
    expect(formatChapterNumber(0)).toBe("01");
    expect(formatChapterNumber(20)).toBe("21");
  });
});
