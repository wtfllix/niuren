import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import ffmpegPath from "ffmpeg-static";
import { NextResponse } from "next/server";
import { isLocalSameOriginRequest } from "@/lib/maintenance-security";
import storage from "@/data/media-storage.json";

export const dynamic = "force-dynamic";

const run = promisify(execFile);
const MAX_VIDEO_SIZE = 300 * 1024 * 1024;
const extensions = new Set([".mp4", ".mov", ".m4v", ".webm", ".mkv"]);

function safeBaseName(filename: string) {
  const withoutExtension = path.basename(filename, path.extname(filename));
  return withoutExtension
    .normalize("NFKD")
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase()
    .slice(0, 48) || "home-video";
}

export async function POST(request: Request) {
  if (!isLocalSameOriginRequest(request)) {
    return NextResponse.json({ error: "此接口仅允许本机开发环境访问。" }, { status: 404 });
  }

  const declaredLength = Number(request.headers.get("content-length") ?? 0);
  if (declaredLength > MAX_VIDEO_SIZE + 100_000) {
    return NextResponse.json({ error: "视频不能超过 300MB。" }, { status: 413 });
  }

  let temporaryPath = "";
  let videoTargetPath = "";
  let posterTargetPath = "";
  try {
    const formData = await request.formData();
    const file = formData.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json({ error: "请选择视频文件。" }, { status: 400 });
    }

    const extension = path.extname(file.name).toLowerCase();
    if (!extensions.has(extension)) {
      return NextResponse.json({ error: "只支持 MP4、MOV、M4V、WebM 或 MKV。" }, { status: 400 });
    }
    if (!file.size || file.size > MAX_VIDEO_SIZE) {
      return NextResponse.json({ error: "视频不能超过 300MB。" }, { status: 413 });
    }
    if (!ffmpegPath) throw new Error("视频转换工具不可用。");

    const videoDirectory = path.resolve(process.cwd(), "public", "videos", "home");
    const posterDirectory = path.resolve(process.cwd(), "public", "images", "home-videos");
    await Promise.all([
      fs.mkdir(videoDirectory, { recursive: true, mode: 0o755 }),
      fs.mkdir(posterDirectory, { recursive: true, mode: 0o755 }),
    ]);

    const token = `${Date.now().toString(36)}-${randomUUID().slice(0, 6)}`;
    const baseName = `${safeBaseName(file.name)}-${token}`;
    temporaryPath = path.resolve(os.tmpdir(), `niuren-home-video-${randomUUID()}${extension}`);
    videoTargetPath = path.resolve(videoDirectory, `${baseName}.mp4`);
    posterTargetPath = path.resolve(posterDirectory, `${baseName}-first-frame.jpg`);
    if (
      path.dirname(temporaryPath) !== path.resolve(os.tmpdir())
      || path.dirname(videoTargetPath) !== videoDirectory
      || path.dirname(posterTargetPath) !== posterDirectory
    ) {
      throw new Error("视频文件路径校验失败。操作已停止。");
    }

    await fs.writeFile(temporaryPath, new Uint8Array(await file.arrayBuffer()), { mode: 0o600 });
    await run(ffmpegPath, [
      "-hide_banner", "-loglevel", "error", "-nostdin", "-y",
      "-i", temporaryPath,
      "-map", "0:v:0", "-an",
      "-vf", `scale=min(${storage.homeVideo.maxWidth}\\,iw):-2,fps=${storage.homeVideo.fps}`,
      "-c:v", "libx264", "-preset", "medium", "-crf", String(storage.homeVideo.crf),
      "-pix_fmt", "yuv420p", "-movflags", "+faststart",
      videoTargetPath,
    ], { timeout: 300_000, maxBuffer: 2_000_000 });
    if ((await fs.stat(videoTargetPath)).size > storage.homeVideo.maxBytes) {
      throw new Error(`首页片段压缩后仍超过 ${storage.homeVideo.maxBytes / 1048576}MiB，请先裁短视频再上传。`);
    }
    await run(ffmpegPath, [
      "-hide_banner", "-loglevel", "error", "-nostdin", "-y",
      "-i", videoTargetPath, "-frames:v", "1", "-q:v", "2", posterTargetPath,
    ], { timeout: 60_000, maxBuffer: 1_000_000 });

    return NextResponse.json({
      ok: true,
      videoSrc: `/videos/home/${path.basename(videoTargetPath)}`,
      posterSrc: `/images/home-videos/${path.basename(posterTargetPath)}`,
      title: path.basename(file.name, extension).trim(),
    });
  } catch (error) {
    await Promise.all([
      videoTargetPath ? fs.rm(videoTargetPath, { force: true }).catch(() => undefined) : Promise.resolve(),
      posterTargetPath ? fs.rm(posterTargetPath, { force: true }).catch(() => undefined) : Promise.resolve(),
    ]);
    const message = error instanceof Error ? error.message : "视频上传失败。";
    return NextResponse.json({ error: `视频处理失败：${message}` }, { status: 500 });
  } finally {
    if (temporaryPath) await fs.rm(temporaryPath, { force: true }).catch(() => undefined);
  }
}
