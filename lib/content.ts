import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import rawPeople from "@/content/people.json";
import type { Person } from "@/lib/types";
export { formatDate } from "@/lib/format";

const isoDate = /^\d{4}-\d{2}-\d{2}$/;

const dateSchema = z.string().refine(
  (value) => isoDate.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00+08:00`)),
  "日期必须是有效的 YYYY-MM-DD",
);

const imageSchema = z.string().refine((value) => value.startsWith("/images/"), {
  message: "图片必须位于 public/images 目录",
});

const sourceSchema = z.object({
  label: z.string().min(1),
  url: z.url().optional(),
});

const socialUrlSchema = z.url().refine((value) => new URL(value).protocol === "https:", {
  message: "社交链接必须使用 HTTPS",
});

const socialLinkSchema = z.object({
  platform: z.string().min(1).max(30),
  handle: z.string().min(1).max(80),
  url: socialUrlSchema.optional(),
});

const bilibiliUrlSchema = z.url().refine((value) => {
  const url = new URL(value);
  return (
    url.protocol === "https:" &&
    (url.hostname === "bilibili.com" || url.hostname.endsWith(".bilibili.com"))
  );
}, "视频地址必须使用 Bilibili HTTPS 域名");

const videoSchema = z.object({
  id: z.string().min(6),
  title: z.string().min(1),
  date: dateSchema,
  description: z.string().min(1),
  bilibiliUrl: bilibiliUrlSchema,
  sourceLabel: z.string().min(1).optional(),
  coverImage: imageSchema.optional(),
});

export const personSchema = z.object({
  id: z.string().min(6),
  slug: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  name: z.string().min(1),
  aliases: z.array(z.string().min(1)).default([]),
  summary: z.string().min(1),
  firstSeen: dateSchema,
  tags: z.array(z.string().min(1)).default([]),
  timelinePhoto: imageSchema,
  coverImage: imageSchema.optional(),
  isDemo: z.boolean().optional().default(false),
  socialLinks: z.array(socialLinkSchema).max(12).default([]),
  sources: z.array(sourceSchema).default([]),
  videos: z.array(videoSchema).default([]),
});

const peopleSchema = z.array(personSchema).superRefine((people, ctx) => {
  const ids = new Set<string>();
  const slugs = new Set<string>();
  const videoIds = new Set<string>();

  people.forEach((person, index) => {
    if (ids.has(person.id)) {
      ctx.addIssue({ code: "custom", message: `人物 ID 重复：${person.id}`, path: [index, "id"] });
    }
    if (slugs.has(person.slug)) {
      ctx.addIssue({ code: "custom", message: `人物 slug 重复：${person.slug}`, path: [index, "slug"] });
    }
    ids.add(person.id);
    slugs.add(person.slug);

    person.videos.forEach((video, videoIndex) => {
      if (videoIds.has(video.id)) {
        ctx.addIssue({
          code: "custom",
          message: `视频 ID 重复：${video.id}`,
          path: [index, "videos", videoIndex, "id"],
        });
      }
      videoIds.add(video.id);
    });
  });
});

function verifyImages(people: Person[]) {
  if (process.env.NODE_ENV === "test") return;

  for (const person of people) {
    const images = [
      person.timelinePhoto,
      person.coverImage,
      ...person.videos.map((video) => video.coverImage),
    ].filter(Boolean) as string[];
    for (const image of images) {
      const absolutePath = path.join(process.cwd(), "public", image.slice(1));
      if (!fs.existsSync(absolutePath)) {
        throw new Error(`人物 ${person.name} 缺少图片：${image}`);
      }
    }
  }
}

export function parsePeople(value: unknown) {
  const parsed = peopleSchema.parse(value);
  verifyImages(parsed);
  return parsed;
}

const parsedPeople = parsePeople(rawPeople);

export const people = [...parsedPeople].sort((a, b) => a.firstSeen.localeCompare(b.firstSeen));

export function getPerson(slug: string) {
  return people.find((person) => person.slug === slug);
}
