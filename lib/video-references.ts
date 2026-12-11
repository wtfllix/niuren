import type { VideoReference } from "@/lib/types";

type ReferencePerson = {
  name: string;
  slug: string;
  videoIds: string[];
};

type ReferenceEvent = {
  title: string;
  id: string;
  videoIds: string[];
  archived?: boolean;
};

type ReferenceMoments = {
  moments: Array<{ shortTitle: string; videoId: string }>;
};

export function collectVideoReferences(
  people: ReferencePerson[],
  events: ReferenceEvent[],
  moments: ReferenceMoments,
): VideoReference[] {
  return [
    ...people.flatMap((person) => person.videoIds.map((videoId) => ({
      videoId,
      owner: `嘉宾“${person.name}”`,
      href: `/people/${person.slug}`,
    }))),
    ...events.flatMap((event) => event.videoIds.map((videoId) => ({
      videoId,
      owner: `行程“${event.title}”${event.archived ? "（已归档）" : ""}`,
      href: `/journey?event=${encodeURIComponent(event.id)}`,
    }))),
    ...moments.moments.map((moment) => ({
      videoId: moment.videoId,
      owner: `首页精选“${moment.shortTitle}”`,
      href: "/",
    })),
  ];
}
