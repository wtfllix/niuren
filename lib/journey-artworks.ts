import type { TimelineEvent } from "@/lib/types";

export type JourneyEventArtwork = {
  sceneImage?: string;
  thumbnailImage?: string;
  objectPosition: string;
  mobileObjectPosition?: string;
  thumbnailPosition: string;
  textTheme: "dark" | "light";
  scrim: "none" | "subtle" | "medium";
};

export type JourneyArtworkMap = Record<string, JourneyEventArtwork>;

/**
 * Compatibility bridge from the main-branch timeline JSON to the Journey V2
 * presentation model. The management UI remains the source of truth.
 */
export function createJourneyArtworkMap(
  events: readonly Pick<TimelineEvent, "id" | "journeyArtwork" | "journeyThumbnail" | "journeyFocus">[],
): JourneyArtworkMap {
  const artworks: JourneyArtworkMap = {};
  for (const event of events) {
    if (!event.journeyArtwork && !event.journeyThumbnail && !event.journeyFocus) continue;
    artworks[event.id] = {
      ...(event.journeyArtwork ? { sceneImage: event.journeyArtwork } : {}),
      ...(event.journeyThumbnail ? { thumbnailImage: event.journeyThumbnail } : {}),
      objectPosition: event.journeyFocus?.desktop ?? "50% 50%",
      mobileObjectPosition: event.journeyFocus?.mobile,
      thumbnailPosition: event.journeyFocus?.thumbnail ?? "50% 50%",
      textTheme: "dark",
      scrim: "subtle",
    };
  }
  return artworks;
}
