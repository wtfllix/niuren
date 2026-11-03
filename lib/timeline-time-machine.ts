import { formatDate } from "@/lib/format";
import type { ResolvedTimelineEvent } from "@/lib/timeline-events";

export type TimelineVideoTarget = {
  videoId: string;
  bilibiliUrl: string;
  title: string;
  date: string;
  coverImage: string | null;
  nodeId: string;
  nodeTitle: string;
  nodeDate: string;
};

export type TimelinePreview = { videoId: string; coverImage: string; date: string };

// The card entrance completes before the countdown starts, so the three
// seconds always belong to a fully visible card.
export const TIME_MACHINE_COUNTDOWN_MS = 3000;

const isoDate = /^\d{4}-\d{2}-\d{2}$/;

function isLocalCover(value: string | undefined): value is string {
  return typeof value === "string" && value.startsWith("/images/") && !value.includes("..");
}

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
    const validNode = Boolean(event.id && event.title.trim() && isoDate.test(event.date));
    if (!validNode || !video.id || !video.title.trim() || !isoDate.test(video.date) || !valid || seen.has(video.id)) return [];
    seen.add(video.id);
    return [{
      videoId: video.id,
      bilibiliUrl: video.bilibiliUrl,
      title: video.title,
      date: video.date,
      coverImage: isLocalCover(video.coverImage) ? video.coverImage : null,
      nodeId: event.id,
      nodeTitle: event.title,
      nodeDate: event.date,
    }];
  }));
}

export function pickTimelineVideo(
  targets: TimelineVideoTarget[],
  previousId?: string,
  random = Math.random,
  seen?: ReadonlySet<string>,
) {
  const alternatives = targets.filter((target) => target.videoId !== previousId);
  const base = alternatives.length ? alternatives : targets;
  if (!base.length) return null;
  // Within one session, ride every memory once before the cycle restarts.
  const fresh = seen ? base.filter((target) => !seen.has(target.videoId)) : base;
  const pool = fresh.length ? fresh : base;
  return pool[Math.min(pool.length - 1, Math.max(0, Math.floor(random() * pool.length)))];
}

export type TimeMachineSession = { seen: Set<string> };

// Draw for one continuous time-machine session. The pool is exhausted before
// repeats, and a fresh cycle still avoids the video that just played. A single
// usable video is allowed to repeat because there is no alternative.
export function pickNextTimelineVideo(
  targets: TimelineVideoTarget[],
  session: TimeMachineSession,
  previousId?: string,
  random = Math.random,
) {
  if (targets.length > 0 && session.seen.size >= targets.length) session.seen.clear();
  const picked = pickTimelineVideo(targets, previousId, random, session.seen);
  if (!picked) return null;
  session.seen.add(picked.videoId);
  return picked;
}

// Prefer the timeline node's own name; fall back to its date when the node has
// no usable name, so the heading never reads "你被传送到了  节点".
export function timeMachineNodeName(node: { title?: string; date: string }) {
  const title = node.title?.trim();
  return title || formatDate(node.date);
}

export function timeMachineSecondsLeft(remainingMs: number) {
  if (!Number.isFinite(remainingMs) || remainingMs <= 0) return 0;
  return Math.ceil(remainingMs / 1000);
}
