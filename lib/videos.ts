import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import rawVideos from "@/content/videos.json";
import type { Video } from "@/lib/types";

const isoDate = /^\d{4}-\d{2}-\d{2}$/;
const dateSchema = z.string().refine(
  (value) => isoDate.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00+08:00`)),
  "日期必须是有效的 YYYY-MM-DD",
);
const imageSchema = z.string().refine((value) => value.startsWith("/images/"), "图片必须位于 public/images 目录");
const bilibiliUrlSchema = z.url().refine((value) => {
  const url = new URL(value);
  return url.protocol === "https:" && (url.hostname === "bilibili.com" || url.hostname.endsWith(".bilibili.com"));
}, "视频地址必须使用 Bilibili HTTPS 域名");

export const videoSchema = z.object({
  id: z.string().min(6),
  bvid: z.string().regex(/^BV[0-9A-Za-z]{10}$/),
  title: z.string().min(1),
  date: dateSchema,
  description: z.string().min(1).optional(),
  bilibiliUrl: bilibiliUrlSchema,
  sourceLabel: z.string().min(1).optional(),
  coverImage: imageSchema.optional(),
}).superRefine((video, ctx) => {
  const urlBvid = video.bilibiliUrl.match(/BV[0-9A-Za-z]{10}/)?.[0];
  if (urlBvid !== video.bvid) ctx.addIssue({ code: "custom", message: "BVID 必须与视频链接一致", path: ["bvid"] });
});

const videosSchema = z.array(videoSchema).superRefine((items, ctx) => {
  const ids = new Set<string>();
  const bvids = new Set<string>();
  items.forEach((video, index) => {
    if (ids.has(video.id)) ctx.addIssue({ code: "custom", message: `视频 ID 重复：${video.id}`, path: [index, "id"] });
    if (bvids.has(video.bvid)) ctx.addIssue({ code: "custom", message: `BVID 重复：${video.bvid}`, path: [index, "bvid"] });
    ids.add(video.id);
    bvids.add(video.bvid);
  });
});

function verifyVideoFiles(items: Video[]) {
  if (process.env.NODE_ENV === "test") return;
  for (const video of items) {
    if (!video.coverImage) continue;
    const absolutePath = path.join(process.cwd(), "public", video.coverImage.slice(1));
    if (!fs.existsSync(absolutePath)) throw new Error(`视频“${video.title}”缺少封面：${video.coverImage}`);
  }
}

export function parseVideos(value: unknown) {
  const parsed = videosSchema.parse(value);
  verifyVideoFiles(parsed);
  return parsed;
}

export const videos = parseVideos(rawVideos);
export const videoById = new Map(videos.map((video) => [video.id, video]));
export const videoByBvid = new Map(videos.map((video) => [video.bvid, video]));
