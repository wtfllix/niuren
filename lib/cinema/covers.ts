import "server-only";
import fs from "node:fs/promises";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import sharp from "sharp";
import { cinemaCoverFilename, cinemaCoverPrefix } from "./cover-url";
import { assertSafePublicHost, type LookupFn } from "./video-link";

export const MAX_CINEMA_COVER_BYTES = 5 * 1024 * 1024;
export const MAX_CINEMA_COVER_DIMENSION = 4096;
const MAX_OUTPUT_EDGE = 1600;
const FETCH_COVER_TIMEOUT_MS = 8_000;

export class CinemaCoverError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
    this.name = "CinemaCoverError";
  }
}

export function cinemaCoverDirectory(): string {
  return process.env.CINEMA_COVER_DIR?.trim() || path.join(process.cwd(), ".local", "cinema-covers");
}

export function cinemaCoverPath(filename: string): string {
  if (!cinemaCoverFilename.test(filename)) {
    throw new CinemaCoverError("封面文件名无效。", 400);
  }
  const root = path.resolve(cinemaCoverDirectory());
  const resolved = path.resolve(root, filename);
  if (path.dirname(resolved) !== root) {
    throw new CinemaCoverError("封面文件路径无效。", 400);
  }
  return resolved;
}

const ALLOWED_FORMATS = new Set(["jpeg", "png", "webp"]);
const ALLOWED_MIME_TO_FORMAT: Record<string, string> = {
  "image/jpeg": "jpeg",
  "image/png": "png",
  "image/webp": "webp",
};

export async function processAndStoreCinemaCover(
  bytes: Buffer,
  expectedMime?: string,
): Promise<{ url: string; width: number; height: number; filename: string }> {
  if (!bytes.length || bytes.length > MAX_CINEMA_COVER_BYTES) {
    throw new CinemaCoverError("封面图片大小必须在 5MB 以内。", 413);
  }

  let expectedFormat: string | undefined;
  if (expectedMime) {
    expectedFormat = ALLOWED_MIME_TO_FORMAT[expectedMime];
    if (!expectedFormat) {
      throw new CinemaCoverError("仅支持 JPG、PNG、WebP 格式的封面图片。", 400);
    }
  }

  let output: Buffer;
  let width: number;
  let height: number;
  try {
    const image = sharp(bytes, {
      limitInputPixels: MAX_CINEMA_COVER_DIMENSION * MAX_CINEMA_COVER_DIMENSION,
      animated: false,
    });
    const metadata = await image.metadata();
    if (
      !metadata.format
      || !ALLOWED_FORMATS.has(metadata.format)
      || (expectedFormat && metadata.format !== expectedFormat)
      || !metadata.width
      || !metadata.height
      || metadata.width > MAX_CINEMA_COVER_DIMENSION
      || metadata.height > MAX_CINEMA_COVER_DIMENSION
      || (metadata.pages ?? 1) > 1
    ) {
      throw new Error("invalid image metadata");
    }

    // Preserve aspect ratio, strip metadata via re-encoding, and avoid oversized output.
    const pipeline = image.rotate();
    if (metadata.width > MAX_OUTPUT_EDGE || metadata.height > MAX_OUTPUT_EDGE) {
      pipeline.resize({
        width: MAX_OUTPUT_EDGE,
        height: MAX_OUTPUT_EDGE,
        fit: "inside",
        withoutEnlargement: true,
      });
    }
    const result = await pipeline.webp({ quality: 88 }).toBuffer({ resolveWithObject: true });
    output = result.data;
    width = result.info.width;
    height = result.info.height;
  } catch {
    throw new CinemaCoverError("图片无法解析，请使用宽高不超过 4096px 的单帧 JPG、PNG 或 WebP 图片。", 400);
  }

  const filename = `${createHash("sha256").update(output).digest("hex")}.webp`;
  const destination = cinemaCoverPath(filename);
  await fs.mkdir(path.dirname(destination), { recursive: true, mode: 0o700 });
  const temporary = `${destination}.${randomUUID()}.tmp`;
  try {
    await fs.writeFile(temporary, output, { flag: "wx", mode: 0o600 });
    try {
      await fs.link(temporary, destination);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
  } finally {
    await fs.unlink(temporary).catch(() => {});
  }

  return {
    url: `${cinemaCoverPrefix}${filename}`,
    width,
    height,
    filename,
  };
}

export async function uploadCinemaCoverFile(file: File) {
  if (!ALLOWED_MIME_TO_FORMAT[file.type]) {
    throw new CinemaCoverError("仅支持 JPG、PNG、WebP 格式的封面图片。", 400);
  }
  if (!file.size || file.size > MAX_CINEMA_COVER_BYTES) {
    throw new CinemaCoverError("封面图片大小必须在 5MB 以内。", 413);
  }
  const bytes = Buffer.from(await file.arrayBuffer());
  return processAndStoreCinemaCover(bytes, file.type);
}

export function validateBilibiliCoverCdnUrl(rawUrl: string): URL {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new CinemaCoverError("外部封面地址格式无效。", 400);
  }
  if (url.protocol === "http:") url.protocol = "https:";
  if (url.protocol !== "https:" || url.username || url.password || url.port) {
    throw new CinemaCoverError("外部封面地址不符合安全要求。", 400);
  }
  const host = url.hostname.toLowerCase();
  const allowed = host === "hdslb.com"
    || host.endsWith(".hdslb.com")
    || host === "biliimg.com"
    || host.endsWith(".biliimg.com");
  if (!allowed) {
    throw new CinemaCoverError("拒绝抓取非允许 CDN 域名的外部封面。", 400);
  }
  return url;
}

export type FetchCoverOptions = {
  fetchImpl?: typeof fetch;
  lookupFn?: LookupFn;
  referer?: string;
};

export async function fetchAndStoreBilibiliCover(
  rawUrl: string,
  options: FetchCoverOptions = {},
): Promise<{ url: string; width: number; height: number; filename: string }> {
  const safeUrl = validateBilibiliCoverCdnUrl(rawUrl);
  await assertSafePublicHost(safeUrl.hostname, options.lookupFn);

  const fetchImpl = options.fetchImpl ?? fetch;
  let response: Response;
  try {
    response = await fetchImpl(safeUrl.href, {
      method: "GET",
      headers: {
        "User-Agent": "Mozilla/5.0 (compatible; NiurenCinema/1.0)",
        Referer: options.referer ?? "https://www.bilibili.com/",
      },
      redirect: "error",
      signal: AbortSignal.timeout(FETCH_COVER_TIMEOUT_MS),
      cache: "no-store",
    });
  } catch {
    throw new CinemaCoverError("抓取 B 站封面超时或失败。", 502);
  }

  if (!response.ok || !response.body) {
    await response.body?.cancel().catch(() => {});
    throw new CinemaCoverError(`B 站封面返回异常状态（${response.status}）。`, 502);
  }

  const declaredLength = Number(response.headers.get("content-length") ?? 0);
  if (declaredLength > MAX_CINEMA_COVER_BYTES) {
    await response.body.cancel().catch(() => {});
    throw new CinemaCoverError("B 站封面超过 5MB，已取消自动抓取。", 413);
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_CINEMA_COVER_BYTES) {
        await reader.cancel().catch(() => {});
        throw new CinemaCoverError("B 站封面超过 5MB，已取消自动抓取。", 413);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const bytes = Buffer.concat(chunks);
  // Do not blindly trust remote Content-Type; rely on sharp decoding + format check.
  return processAndStoreCinemaCover(bytes);
}
