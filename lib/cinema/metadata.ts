import "server-only";
import { z } from "zod";
import { fetchAndStoreBilibiliCover } from "./covers";
import {
  assertSafePublicHost,
  CinemaVideoLinkError,
  resolveCinemaVideoInput,
  type LookupFn,
  type ParsedCinemaVideo,
} from "./video-link";

const METADATA_TIMEOUT_MS = 8_000;
const MAX_METADATA_BYTES = 512 * 1024;
const BILIBILI_API_HOST = "api.bilibili.com";

const bilibiliPageSchema = z.object({
  page: z.number().int().positive(),
  part: z.string().optional(),
  duration: z.number().int().nonnegative().optional(),
});

const bilibiliViewResponseSchema = z.object({
  code: z.number(),
  message: z.string().optional(),
  data: z.object({
    bvid: z.string().regex(/^BV[0-9A-Za-z]{10}$/),
    title: z.string().min(1),
    desc: z.string().optional(),
    pic: z.string().optional(),
    pubdate: z.number().int().positive().optional(),
    duration: z.number().int().nonnegative().optional(),
    owner: z.object({
      name: z.string().optional(),
    }).optional(),
    pages: z.array(bilibiliPageSchema).optional(),
  }).optional(),
});

export type ResolvedCinemaMetadata = {
  video: ParsedCinemaVideo;
  metadataFetched: boolean;
  warning: string | null;
  title: string | null;
  author: string | null;
  durationSeconds: number | null;
  sourcePublishedAt: string | null;
  coverUrl: string | null;
  totalParts: number | null;
  partTitle: string | null;
};

export type FetchMetadataOptions = {
  fetchImpl?: typeof fetch;
  lookupFn?: LookupFn;
  downloadCover?: boolean;
};

async function readBoundedText(response: Response, maxBytes: number): Promise<string> {
  if (!response.body) throw new Error("空响应体");
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new Error("元数据响应体积过大");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks).toString("utf8");
}

export async function resolveAndFetchCinemaMetadata(
  rawInput: string,
  options: FetchMetadataOptions = {},
): Promise<ResolvedCinemaMetadata> {
  // Step 1: validate and resolve link (including b23.tv short URLs).
  // If this fails, we cannot produce a canonical video link, so throw immediately.
  const video = await resolveCinemaVideoInput(rawInput, {
    fetchImpl: options.fetchImpl,
    lookupFn: options.lookupFn,
  });

  const fallback = (warning: string): ResolvedCinemaMetadata => ({
    video,
    metadataFetched: false,
    warning,
    title: null,
    author: null,
    durationSeconds: null,
    sourcePublishedAt: null,
    coverUrl: null,
    totalParts: null,
    partTitle: null,
  });

  const fetchImpl = options.fetchImpl ?? fetch;
  try {
    await assertSafePublicHost(BILIBILI_API_HOST, options.lookupFn);
  } catch (error) {
    return fallback(error instanceof Error ? error.message : "元数据接口域名校验失败，可手动填写信息后保存。");
  }

  let response: Response;
  try {
    response = await fetchImpl(
      `https://${BILIBILI_API_HOST}/x/web-interface/view?bvid=${encodeURIComponent(video.externalId)}`,
      {
        method: "GET",
        headers: {
          "User-Agent": "Mozilla/5.0 (compatible; NiurenCinema/1.0)",
          Referer: "https://www.bilibili.com/",
        },
        redirect: "error",
        signal: AbortSignal.timeout(METADATA_TIMEOUT_MS),
        cache: "no-store",
      },
    );
  } catch {
    return fallback("自动获取 B 站视频信息超时或网络不可达，已保留标准链接，可直接手动填写后保存。");
  }

  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    return fallback(`B 站视频信息接口返回 ${response.status}，已保留标准链接，可手动填写信息后保存。`);
  }

  let parsedPayload: z.infer<typeof bilibiliViewResponseSchema>;
  try {
    const text = await readBoundedText(response, MAX_METADATA_BYTES);
    parsedPayload = bilibiliViewResponseSchema.parse(JSON.parse(text));
  } catch {
    return fallback("B 站视频信息解析失败，已保留标准链接，可手动填写信息后保存。");
  }

  if (parsedPayload.code !== 0 || !parsedPayload.data || parsedPayload.data.bvid !== video.externalId) {
    return fallback(parsedPayload.message
      ? `B 站未返回该视频信息（${parsedPayload.message}），可核对链接或手动填写后保存。`
      : "B 站未返回该视频信息（视频可能已删除或暂不可访问），可手动填写后保存。");
  }

  const data = parsedPayload.data;
  const pages = data.pages ?? [];
  const totalParts = pages.length > 0 ? pages.length : null;
  let partTitle: string | null = null;
  let durationSeconds: number | null = null;

  if (pages.length > 0) {
    const matchedPage = pages.find((item) => item.page === video.part);
    if (!matchedPage) {
      throw new CinemaVideoLinkError(`该视频共有 ${pages.length} 个分 P，所选分 P（P${video.part}）不存在。`, 400);
    }
    if (matchedPage.part && matchedPage.part.trim()) {
      partTitle = matchedPage.part.trim().slice(0, 120);
    }
    if (typeof matchedPage.duration === "number" && matchedPage.duration > 0 && matchedPage.duration <= 864_000) {
      durationSeconds = matchedPage.duration;
    }
  } else if (typeof data.duration === "number" && data.duration > 0 && data.duration <= 864_000) {
    durationSeconds = data.duration;
  }

  const baseTitle = data.title.trim();
  const resolvedTitle = pages.length > 1 && partTitle && !baseTitle.includes(partTitle)
    ? `${baseTitle} - P${video.part} ${partTitle}`.slice(0, 160)
    : baseTitle.slice(0, 160);

  const author = data.owner?.name?.trim().slice(0, 80) || "";
  const sourcePublishedAt = data.pubdate ? new Date(data.pubdate * 1_000).toISOString() : null;

  let coverUrl: string | null = null;
  let warning: string | null = null;
  if (options.downloadCover !== false && data.pic) {
    try {
      const stored = await fetchAndStoreBilibiliCover(data.pic, {
        fetchImpl,
        lookupFn: options.lookupFn,
        referer: `https://www.bilibili.com/video/${video.externalId}/`,
      });
      coverUrl = stored.url;
    } catch {
      warning = "视频基础信息已填充，但自动转存封面失败，可手动上传封面或留空使用默认占位图。";
    }
  }

  return {
    video,
    metadataFetched: true,
    warning,
    title: resolvedTitle,
    author,
    durationSeconds,
    sourcePublishedAt,
    coverUrl,
    totalParts,
    partTitle,
  };
}
