import { describe, expect, it } from "vitest";
import {
  getQuickLinkPreset,
  HOME_QUICK_LINK_CATEGORIES,
  HOME_QUICK_LINK_PRESETS,
  isKnownQuickLinkId,
  MAX_CUSTOM_QUICK_LINKS,
  normalizeQuickLinkIds,
} from "@/lib/home-quick-links";

describe("home quick links preset registry", () => {
  it("contains the 11 approved presets with unique IDs and valid routes", () => {
    expect(HOME_QUICK_LINK_PRESETS).toHaveLength(11);
    const ids = HOME_QUICK_LINK_PRESETS.map((item) => item.id);
    expect(new Set(ids).size).toBe(HOME_QUICK_LINK_PRESETS.length);

    const categoryIds = new Set(HOME_QUICK_LINK_CATEGORIES.map((category) => category.id));
    for (const preset of HOME_QUICK_LINK_PRESETS) {
      expect(categoryIds.has(preset.category)).toBe(true);
      expect(preset.label.trim().length).toBeGreaterThan(0);
      expect(preset.desc.trim().length).toBeGreaterThan(0);
      if ("external" in preset && preset.external) {
        expect(preset.href.startsWith("https://")).toBe(true);
      } else {
        expect(preset.href.startsWith("/")).toBe(true);
      }
    }
  });

  it("validates and resolves known preset IDs", () => {
    expect(isKnownQuickLinkId("say")).toBe(true);
    expect(isKnownQuickLinkId("live_room")).toBe(true);
    expect(isKnownQuickLinkId("unknown_module")).toBe(false);

    expect(getQuickLinkPreset("merge_calf")?.href).toBe("/games/merge-calf");
    expect(getQuickLinkPreset("live_room")?.external).toBe(true);
    expect(getQuickLinkPreset("retired_id")).toBeUndefined();
  });

  it("normalizes user selections by deduplicating, dropping unknown IDs, and clamping to max slots", () => {
    expect(
      normalizeQuickLinkIds(["say", "retired_module", "say", "danmu", "merge_calf", "pubg"]),
    ).toEqual(["say", "danmu", "merge_calf"]);
    expect(MAX_CUSTOM_QUICK_LINKS).toBe(3);
  });
});
