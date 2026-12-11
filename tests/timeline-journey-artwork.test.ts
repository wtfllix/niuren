import { describe, expect, it } from "vitest";
import { timelineEventSchema } from "@/lib/timeline-events";

describe("timeline Journey artwork schema", () => {
  it("accepts independent artwork, thumbnail, and three focus positions", () => {
    const parsed = timelineEventSchema.parse({
      id: "event_test_journey",
      title: "插画测试",
      date: "2026-12-10",
      participants: [],
      summary: "内容",
      tags: [],
      timelinePhoto: "/images/events/test/timeline.webp",
      videoIds: [],
      sources: [],
      journeyArtwork: "/images/events/test/journey-artwork.webp",
      journeyThumbnail: "/images/events/test/journey-thumbnail.webp",
      journeyFocus: {
        desktop: "42% 55%",
        mobile: "48% 62%",
        thumbnail: "50% 45%",
      },
    });
    expect(parsed.archived).toBeUndefined();
    expect(parsed.journeyFocus?.desktop).toBe("42% 55%");
  });

  it("rejects invalid focus percentages", () => {
    const result = timelineEventSchema.safeParse({
      id: "event_test_journey",
      title: "插画测试",
      date: "2026-12-10",
      participants: [],
      summary: "内容",
      tags: [],
      timelinePhoto: "/images/events/test/timeline.webp",
      videoIds: [],
      sources: [],
      journeyFocus: {
        desktop: "101% 50%",
        mobile: "50% 50%",
        thumbnail: "50% 50%",
      },
    });
    expect(result.success).toBe(false);
  });
});
