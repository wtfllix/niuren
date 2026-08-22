import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import ffmpegPath from "ffmpeg-static";
import { NextResponse } from "next/server";
import { isLocalSameOriginRequest } from "@/lib/maintenance-security";

export const dynamic = "force-dynamic";

const run = promisify(execFile);
const MAX_AUDIO_SIZE = 60 * 1024 * 1024;
const extensions = new Set([".mp3", ".m4a", ".ogg", ".wav"]);

function safeBaseName(filename: string) {
  const withoutExtension = path.basename(filename, path.extname(filename));
  return withoutExtension
    .normalize("NFKC")
    .replace(/[^a-zA-Z0-9\u3400-\u9fff]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60) || "song";
}

export async function POST(request: Request) {
  if (!isLocalSameOriginRequest(request)) {
    return NextResponse.json({ error: "此接口仅允许本机开发环境访问。" }, { status: 404 });
  }

  const declaredLength = Number(request.headers.get("content-length") ?? 0);
  if (declaredLength > MAX_AUDIO_SIZE + 100_000) {
    return NextResponse.json({ error: "歌曲不能超过 60MB。" }, { status: 413 });
  }

  let temporaryPath = "";
  let targetPath = "";
  try {
    const formData = await request.formData();
    const file = formData.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json({ error: "请选择歌曲文件。" }, { status: 400 });
    }

    const extension = path.extname(file.name).toLowerCase();
    if (!extensions.has(extension)) {
      return NextResponse.json({ error: "只支持 MP3、M4A、OGG 或 WAV。" }, { status: 400 });
    }
    if (!file.size || file.size > MAX_AUDIO_SIZE) {
      return NextResponse.json({ error: "歌曲不能超过 60MB。" }, { status: 413 });
    }
    if (!ffmpegPath) throw new Error("音频转换工具不可用。");

    const audioDirectory = path.resolve(process.cwd(), "public", "audio");
    await fs.mkdir(audioDirectory, { recursive: true, mode: 0o755 });
    const baseName = safeBaseName(file.name);
    const token = Date.now().toString(36);
    targetPath = path.resolve(audioDirectory, `${baseName}-${token}.mp3`);
    temporaryPath = path.resolve(os.tmpdir(), `niuren-audio-${randomUUID()}${extension}`);

    if (path.dirname(targetPath) !== audioDirectory || path.dirname(temporaryPath) !== path.resolve(os.tmpdir())) {
      throw new Error("歌曲文件路径校验失败。操作已停止。");
    }

    await fs.writeFile(temporaryPath, new Uint8Array(await file.arrayBuffer()), { mode: 0o600 });
    await run(ffmpegPath, [
      "-hide_banner", "-loglevel", "error", "-nostdin", "-y",
      "-i", temporaryPath,
      "-vn", "-map_metadata", "0",
      "-codec:a", "libmp3lame", "-q:a", "2",
      targetPath,
    ], { timeout: 120_000, maxBuffer: 1_000_000 });

    return NextResponse.json({
      ok: true,
      path: `/audio/${path.basename(targetPath)}`,
      title: path.basename(file.name, extension).replace(/^\d+[. _-]+/, "").trim(),
    });
  } catch (error) {
    if (targetPath) await fs.rm(targetPath, { force: true }).catch(() => undefined);
    const message = error instanceof Error ? error.message : "歌曲上传失败。";
    return NextResponse.json({ error: `歌曲转换失败：${message}` }, { status: 500 });
  } finally {
    if (temporaryPath) await fs.rm(temporaryPath, { force: true }).catch(() => undefined);
  }
}
