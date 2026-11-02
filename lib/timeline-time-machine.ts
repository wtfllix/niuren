import type { ResolvedTimelineEvent } from "@/lib/timeline-events";

export type TimelineVideoTarget = { videoId: string; bilibiliUrl: string };

// Only videos resolved by the existing timeline loader participate. A video
// linked from multiple events still gets one chance, rather than extra weight.
export function timelineVideoTargets(events: ResolvedTimelineEvent[]): TimelineVideoTarget[] {
  const seen = new Set<string>();
  return events.flatMap((event) => event.videos.flatMap((video) => {
    let valid = false;
    try {
      const url = new URL(video.bilibiliUrl);
      valid = url.protocol === "https:" && (url.hostname === "bilibili.com" || url.hostname.endsWith(".bilibili.com"))
        && /^BV[0-9A-Za-z]{10}$/.test(video.bvid)
        && url.pathname.split("/").includes(video.bvid);
    } catch { /* Invalid links cannot be played. */ }
    if (!event.id || !video.id || !video.title.trim() || !valid || seen.has(video.id)) return [];
    seen.add(video.id);
    return [{ videoId: video.id, bilibiliUrl: video.bilibiliUrl }];
  }));
}

export function pickTimelineVideo(targets: TimelineVideoTarget[], previousId?: string, random = Math.random) {
  const alternatives = targets.filter((target) => target.videoId !== previousId);
  const pool = alternatives.length ? alternatives : targets;
  if (!pool.length) return null;
  return pool[Math.min(pool.length - 1, Math.max(0, Math.floor(random() * pool.length)))];
}
