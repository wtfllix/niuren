import { z } from "zod";
import rawHomeMoments from "@/content/home-moments.json";
import { people } from "@/lib/content";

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

export const homeMomentsSchema = z.object({
  intervalMs: z.number().int().min(5000).max(15000),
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

type ParsedMoment = z.infer<typeof homeMomentSchema>;

export type ResolvedHomeMoment = ParsedMoment & {
  personId: string;
  personName: string;
  personSlug: string;
  date: string;
  coverImage: string;
  bilibiliUrl: string;
};

export function resolveHomeMoments(value: unknown) {
  const parsed = homeMomentsSchema.parse(value);
  const videoIndex = new Map(people.flatMap((person) => person.videos.map((video) => [
    video.id,
    { person, video },
  ] as const)));

  const moments = parsed.moments
    .filter((moment) => moment.enabled)
    .sort((a, b) => a.order - b.order)
    .map((moment): ResolvedHomeMoment => {
      const match = videoIndex.get(moment.videoId);
      if (!match) throw new Error(`首页精选引用了不存在的视频：${moment.videoId}`);
      if (!match.video.coverImage) throw new Error(`首页精选视频缺少封面：${moment.videoId}`);
      return {
        ...moment,
        personId: match.person.id,
        personName: match.person.name,
        personSlug: match.person.slug,
        date: match.video.date,
        coverImage: match.video.coverImage,
        bilibiliUrl: match.video.bilibiliUrl,
      };
    });

  return { intervalMs: parsed.intervalMs, moments };
}

export const homeMoments = resolveHomeMoments(rawHomeMoments);
