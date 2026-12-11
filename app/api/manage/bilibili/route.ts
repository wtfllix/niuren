import { NextResponse } from "next/server";
import { z } from "zod";
import { isSupportedImageType, MAX_IMAGE_SIZE, storeVideoImage } from "@/lib/local-image-storage";
import { isLocalSameOriginRequest } from "@/lib/maintenance-security";
import { parseVideos, videoByBvid, videoById, videos } from "@/lib/videos";
import type { Video } from "@/lib/types";
import { ContentVersionConflictError, expectedContentVersion, readLocalContentVersion, saveLocalContent } from "@/lib/local-content-store";

export const dynamic = "force-dynamic";

const requestSchema = z.object({
  input: z.string().trim().min(1).max(500),
  videoId: z.string().regex(/^[a-z0-9_-]{6,80}$/i),
});

const bilibiliResponseSchema = z.object({
  code: z.number(),
  message: z.string().optional(),
  data: z.object({
    bvid: z.string().regex(/^BV[0-9A-Za-z]{10}$/),
    title: z.string().min(1),
    desc: z.string(),
    pic: z.string().url(),
    pubdate: z.number().int().positive(),
  }).optional(),
});

const requestHeaders = {
  "User-Agent": "Mozilla/5.0 (compatible; NiurenTanhua/1.0; local content manager)",
  Referer: "https://www.bilibili.com/",
};

function extractBvid(value: string) {
  return value.match(/BV[0-9A-Za-z]{10}/)?.[0];
}

async function resolveBvid(input: string) {
  const directBvid = extractBvid(input);
  if (directBvid) return directBvid;

  const shortMatch = input.match(/(?:https?:\/\/)?(?:www\.)?b23\.tv\/[0-9A-Za-z]+/i)?.[0];
  if (!shortMatch) throw new Error("没有找到有效的 BV 号或 b23.tv 分享短链。");

  let currentUrl = new URL(shortMatch.startsWith("http") ? shortMatch : `https://${shortMatch}`);
  for (let redirect = 0; redirect < 3; redirect += 1) {
    if (currentUrl.hostname !== "b23.tv" && currentUrl.hostname !== "www.b23.tv") {
      if (currentUrl.hostname !== "bilibili.com" && !currentUrl.hostname.endsWith(".bilibili.com")) {
        throw new Error("B站短链跳转到了不允许的站点。");
      }
      const bvid = extractBvid(currentUrl.toString());
      if (bvid) return bvid;
      throw new Error("B站短链中没有找到 BV 号。");
    }

    const response = await fetch(currentUrl, {
      headers: requestHeaders,
      redirect: "manual",
      signal: AbortSignal.timeout(8_000),
      cache: "no-store",
    });
    const location = response.headers.get("location");
    if (!location) throw new Error("无法解析这个 B站分享短链。");
    currentUrl = new URL(location, currentUrl);
  }
  throw new Error("B站分享短链跳转次数过多。");
}

function normalizeCoverUrl(value: string) {
  const url = new URL(value);
  if (url.protocol === "http:") url.protocol = "https:";
  const allowed = url.hostname === "hdslb.com"
    || url.hostname.endsWith(".hdslb.com")
    || url.hostname === "biliimg.com"
    || url.hostname.endsWith(".biliimg.com");
  if (url.protocol !== "https:" || !allowed || url.port) {
    throw new Error("B站返回了不受信任的封面地址。");
  }
  return url;
}

async function readImage(response: Response) {
  const declaredLength = Number(response.headers.get("content-length") ?? 0);
  if (declaredLength > MAX_IMAGE_SIZE) throw new Error("B站封面超过 5MB，未自动下载。");
  if (!response.body) throw new Error("B站封面没有可读取的内容。");

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > MAX_IMAGE_SIZE) {
      await reader.cancel();
      throw new Error("B站封面超过 5MB，未自动下载。");
    }
    chunks.push(value);
  }

  const bytes = new Uint8Array(total);
  let offset = 0;
  chunks.forEach((chunk) => {
    bytes.set(chunk, offset);
    offset += chunk.length;
  });
  return bytes;
}

function shanghaiDate(timestamp: number) {
  return new Date(timestamp * 1_000 + 8 * 60 * 60 * 1_000).toISOString().slice(0, 10);
}

export async function POST(request: Request) {
  if (!isLocalSameOriginRequest(request)) {
    return NextResponse.json({ error: "此接口仅允许本机开发环境访问。" }, { status: 404 });
  }

  try {
    const declaredLength = Number(request.headers.get("content-length") ?? 0);
    if (declaredLength > 10_000) {
      return NextResponse.json({ error: "请求内容过大。" }, { status: 413 });
    }
    const body = requestSchema.parse(await request.json());
    const bvid = await resolveBvid(body.input);
    const existingVideo = videoByBvid.get(bvid);
    if (existingVideo) {
      const version = await readLocalContentVersion("videos.json");
      return NextResponse.json({ ok: true, reused: true, bvid, video: existingVideo, version }, { headers: { ETag: `"${version}"` } });
    }

    const metadataResponse = await fetch(
      `https://api.bilibili.com/x/web-interface/view?bvid=${encodeURIComponent(bvid)}`,
      { headers: requestHeaders, signal: AbortSignal.timeout(10_000), cache: "no-store" },
    );
    if (!metadataResponse.ok) throw new Error(`B站视频信息请求失败（${metadataResponse.status}）。`);

    const metadata = bilibiliResponseSchema.parse(await metadataResponse.json());
    if (metadata.code !== 0 || !metadata.data) {
      throw new Error(metadata.message || "B站没有返回这个视频的信息。");
    }

    const coverUrl = normalizeCoverUrl(metadata.data.pic);
    const coverResponse = await fetch(coverUrl, {
      headers: { ...requestHeaders, Referer: `https://www.bilibili.com/video/${bvid}` },
      signal: AbortSignal.timeout(12_000),
      redirect: "error",
      cache: "no-store",
    });
    if (!coverResponse.ok) throw new Error(`B站封面下载失败（${coverResponse.status}）。`);

    const mimeType = coverResponse.headers.get("content-type")?.split(";", 1)[0] ?? "";
    if (!isSupportedImageType(mimeType)) throw new Error("B站返回的封面不是支持的图片格式。");
    const bytes = await readImage(coverResponse);
    const coverImage = await storeVideoImage({
      bytes,
      mimeType,
      slug: body.videoId.toLowerCase().replaceAll("_", "-"),
      imageName: "cover",
    });

    const video: Video = {
      id: body.videoId,
      bvid: metadata.data.bvid,
      title: metadata.data.title.trim(),
      date: shanghaiDate(metadata.data.pubdate),
      description: metadata.data.desc.trim() || undefined,
      bilibiliUrl: `https://www.bilibili.com/video/${metadata.data.bvid}`,
      sourceLabel: "Bilibili",
      coverImage,
    };

    const nextVideos = parseVideos([...videos, video]);
    const saved = await saveLocalContent({ file: "videos.json", value: nextVideos, expectedVersion: expectedContentVersion(request) });
    videos.push(video);
    videoById.set(video.id, video);
    videoByBvid.set(video.bvid, video);

    return NextResponse.json({ ok: true, reused: false, bvid: metadata.data.bvid, video, version: saved.version }, { headers: { ETag: `"${saved.version}"` } });
  } catch (error) {
    if (error instanceof ContentVersionConflictError) {
      return NextResponse.json({ error: error.message, currentVersion: error.currentVersion }, { status: 409 });
    }
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: error.issues[0]?.message ?? "输入格式不正确。" }, { status: 400 });
    }
    const message = error instanceof Error ? error.message : "读取 B站视频失败。";
    const status = error instanceof SyntaxError ? 400 : 502;
    return NextResponse.json({ error: message }, { status });
  }
}
