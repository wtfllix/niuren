import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import rawTimelineEvents from "@/content/timeline-events.json";
import { people } from "@/lib/content";
import { videoById, videos } from "@/lib/videos";
import type { TimelineEvent, Video } from "@/lib/types";

const isoDate = /^\d{4}-\d{2}-\d{2}$/;
const dateSchema = z.string().refine(
  (value) => isoDate.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00+08:00`)),
  "日期必须是有效的 YYYY-MM-DD",
);
const imageSchema = z.string().refine((value) => value.startsWith("/images/"), "图片必须位于 public/images 目录");
const sourceSchema = z.object({ label: z.string().min(1), url: z.url().optional() });
const ambientPresetSchema = z.enum(["default", "city-night", "outdoor", "underwater", "mountain", "water-town", "none"]);
const focusValueSchema = z.string().regex(
  /^(?:0|[1-9]\d?|100)% (?:0|[1-9]\d?|100)%$/,
  "画面焦点必须是两个 0% 到 100% 的百分比值",
);

export const timelineEventSchema = z.object({
  id: z.string().regex(/^event_[a-z0-9_]+$/),
  videoOrder: z.literal("manual").optional(),
  title: z.string().min(1).max(80),
  date: dateSchema,
  endDate: dateSchema.optional(),
  location: z.string().max(80).optional(),
  participants: z.array(z.string().min(1).max(40)).max(20).default([]),
  summary: z.string().min(1).max(1000),
  tags: z.array(z.string().min(1).max(30)).max(20).default([]),
  timelinePhoto: imageSchema,
  videoIds: z.array(z.string().min(6)).default([]),
  sources: z.array(sourceSchema).default([]),
  ambientPreset: ambientPresetSchema.optional(),
  ambientIntensity: z.number().min(0).max(1).optional(),
  journeyArtwork: imageSchema.optional(),
  journeyThumbnail: imageSchema.optional(),
  journeyFocus: z.object({
    desktop: focusValueSchema,
    mobile: focusValueSchema,
    thumbnail: focusValueSchema,
  }).optional(),
  archived: z.boolean().optional(),
}).superRefine((event, ctx) => {
  if (event.endDate && event.endDate < event.date) {
    ctx.addIssue({ code: "custom", message: "结束日期不能早于开始日期", path: ["endDate"] });
  }
  if (new Set(event.videoIds).size !== event.videoIds.length) {
    ctx.addIssue({ code: "custom", message: "同一事件不能重复关联视频", path: ["videoIds"] });
  }
});

const timelineEventsSchema = z.array(timelineEventSchema).superRefine((events, ctx) => {
  const ids = new Set<string>();
  events.forEach((event, index) => {
    if (ids.has(event.id)) ctx.addIssue({ code: "custom", message: `事件 ID 重复：${event.id}`, path: [index, "id"] });
    ids.add(event.id);
  });
});

function verifyEventFiles(events: TimelineEvent[]) {
  if (process.env.NODE_ENV === "test") return;
  for (const event of events) {
    const absolutePath = path.join(process.cwd(), "public", event.timelinePhoto.slice(1));
    if (!fs.existsSync(absolutePath)) throw new Error(`事件“${event.title}”缺少图片：${event.timelinePhoto}`);
  }
}

export function parseTimelineEvents(value: unknown) {
  const parsed = timelineEventsSchema.parse(value);
  for (const event of parsed) {
    for (const videoId of event.videoIds) {
      if (!videoById.has(videoId)) throw new Error(`事件“${event.title}”引用了不存在的视频：${videoId}`);
    }
    for (const image of [event.journeyArtwork, event.journeyThumbnail]) {
      if (!image) continue;
      const absolutePath = path.join(process.cwd(), "public", image.slice(1));
      if (!fs.existsSync(absolutePath)) throw new Error(`事件“${event.title}”缺少 Journey 图片：${image}`);
    }
  }
  verifyEventFiles(parsed);
  return parsed;
}

export type ResolvedTimelineEvent = TimelineEvent & { videos: Video[] };

export const allTimelineEvents: ResolvedTimelineEvent[] = parseTimelineEvents(rawTimelineEvents)
  .sort((a, b) => a.date.localeCompare(b.date))
  .map((event) => ({ ...event, videos: event.videoIds.map((id) => videoById.get(id)!).filter(Boolean) }));

export const timelineEvents = allTimelineEvents.filter((event) => !event.archived);

export function deriveHomeRecentEvents(
  events: readonly ResolvedTimelineEvent[],
  limit = 3,
): ResolvedTimelineEvent[] {
  return [...events]
    .reverse()
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, limit);
}

export const homeRecentEvents: ResolvedTimelineEvent[] = deriveHomeRecentEvents(timelineEvents);

export const availableTimelineVideos = videos.map((video) => ({
  ...video,
  personName: people.filter((person) => person.videoIds.includes(video.id)).map((person) => person.name).join("、") || "未关联嘉宾",
}));
