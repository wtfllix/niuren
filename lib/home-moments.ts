import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import rawHomeMoments from "@/content/home-moments.json";
import { people } from "@/lib/content";
import { videoById } from "@/lib/videos";

const focusValueSchema = z.string().regex(
  /^(?:0|[1-9]\d?|100)% (?:0|[1-9]\d?|100)%$/,
  "封面焦点必须是两个 0% 到 100% 的百分比值",
);

const homeMomentSchema = z.object({
  videoId: z.string().min(6),
  videoSrc: z.string().regex(/^\/videos\/home\/[a-z0-9-]+\.mp4$/, "首页片段必须使用 videos/home 下的 MP4 文件"),
  posterSrc: z.string().regex(/^\/images\/home-videos\/[a-z0-9-]+\.jpg$/, "首页片段首帧必须使用 images/home-videos 下的 JPG 文件"),
  shortTitle: z.string().min(1).max(24),
  order: z.number().int().nonnegative(),
  enabled: z.boolean(),
  focus: z.object({
    desktop: focusValueSchema,
    mobile: focusValueSchema,
  }),
  messages: z.array(z.string().min(1).max(40)).max(8),
});

const homePromotionSchema = z.object({
  id: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "活动 ID 只能包含小写字母、数字和连字符"),
  enabled: z.boolean(),
  placement: z.enum(["first", "last"]),
  eyebrow: z.string().min(1).max(40),
  shortTitle: z.string().min(1).max(32),
  headline: z.string().min(1).max(32),
  description: z.string().min(1).max(80),
  imageSrc: z.string().regex(/^\/images\/[a-zA-Z0-9/_-]+\.(?:avif|webp|png|jpe?g)$/, "活动海报必须使用 images 目录下的图片"),
  href: z.string().regex(/^\/(?!\/)[a-z0-9/_-]*$/, "活动入口必须是站内路径"),
  actionLabel: z.string().min(1).max(16),
  focus: z.object({
    desktop: focusValueSchema,
    mobile: focusValueSchema,
  }),
});

export const homeMomentsSchema = z.object({
  intervalMs: z.number().int().min(5000).max(15000),
  promotion: homePromotionSchema,
  moments: z.array(homeMomentSchema).max(8),
}).superRefine((value, ctx) => {
  const videoIds = new Set<string>();
  const orders = new Set<number>();

  value.moments.forEach((moment, index) => {
    if (videoIds.has(moment.videoId)) {
      ctx.addIssue({ code: "custom", message: `精选视频重复：${moment.videoId}`, path: ["moments", index, "videoId"] });
    }
    if (orders.has(moment.order)) {
      ctx.addIssue({ code: "custom", message: `精选顺序重复：${moment.order}`, path: ["moments", index, "order"] });
    }
    videoIds.add(moment.videoId);
    orders.add(moment.order);
  });

  if (!value.moments.some((moment) => moment.enabled)) {
    ctx.addIssue({ code: "custom", message: "至少需要启用一个首页瞬间", path: ["moments"] });
  }
});

export type HomeMoment = z.infer<typeof homeMomentSchema>;
export type HomePromotion = z.infer<typeof homePromotionSchema>;
export type HomeMomentsConfig = z.infer<typeof homeMomentsSchema>;

function verifyHomeMomentFiles(moments: HomeMoment[]) {
  if (process.env.NODE_ENV === "test") return;

  for (const moment of moments) {
    for (const publicPath of [moment.videoSrc, moment.posterSrc]) {
      const absolutePath = path.resolve(process.cwd(), "public", publicPath.slice(1));
      const publicDirectory = path.resolve(process.cwd(), "public");
      if (!absolutePath.startsWith(`${publicDirectory}${path.sep}`) || !fs.existsSync(absolutePath)) {
        throw new Error(`首页轮播素材不存在：${publicPath}`);
      }
    }
  }
}

function verifyHomePromotionFile(promotion: HomePromotion) {
  if (process.env.NODE_ENV === "test") return;
  const absolutePath = path.resolve(process.cwd(), "public", promotion.imageSrc.slice(1));
  const publicDirectory = path.resolve(process.cwd(), "public");
  if (!absolutePath.startsWith(`${publicDirectory}${path.sep}`) || !fs.existsSync(absolutePath)) {
    throw new Error(`首页活动海报不存在：${promotion.imageSrc}`);
  }
}

export function parseHomeMoments(value: unknown) {
  const parsed = homeMomentsSchema.parse(value);
  verifyHomeMomentFiles(parsed.moments);
  verifyHomePromotionFile(parsed.promotion);
  return parsed;
}

export type ResolvedHomeMoment = HomeMoment & {
  personId?: string;
  personName: string;
  personSlug?: string;
  date: string;
  videoTitle?: string;
  description?: string;
  coverImage: string;
  bilibiliUrl: string;
};

export function resolveHomeMoments(value: unknown) {
  const parsed = parseHomeMoments(value);
  const moments = parsed.moments
    .filter((moment) => moment.enabled)
    .sort((a, b) => a.order - b.order)
    .map((moment): ResolvedHomeMoment => {
      const video = videoById.get(moment.videoId);
      if (!video) throw new Error(`首页精选引用了不存在的视频：${moment.videoId}`);
      if (!video.coverImage) throw new Error(`首页精选视频缺少封面：${moment.videoId}`);
      const person = people.find((item) => item.videoIds.includes(video.id));
      return {
        ...moment,
        personId: person?.id,
        personName: person?.name ?? "行程影像",
        personSlug: person?.slug,
        date: video.date,
        videoTitle: video.title,
        description: video.description,
        coverImage: video.coverImage,
        bilibiliUrl: video.bilibiliUrl,
      };
    });

  return {
    intervalMs: parsed.intervalMs,
    promotion: parsed.promotion.enabled ? parsed.promotion : undefined,
    moments,
  };
}

export const homeMomentsConfig = parseHomeMoments(rawHomeMoments);
export const homeMoments = resolveHomeMoments(homeMomentsConfig);
