import "server-only";
import fs from "node:fs/promises";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import sharp from "sharp";
import { announcementImageFilename, announcementImagePrefix } from "./announcement-image-url";

export const MAX_ANNOUNCEMENT_IMAGE_BYTES = 5 * 1024 * 1024;
export class AnnouncementImageError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

export function announcementImagePath(filename: string) {
  if (!announcementImageFilename.test(filename)) throw new AnnouncementImageError("图片文件名无效。");
  const root = process.env.ANNOUNCEMENT_IMAGE_DIR?.trim() || path.join(process.cwd(), ".local", "announcement-images");
  return path.join(root, filename);
}

export async function uploadAnnouncementImage(file: File) {
  const formats: Record<string, string> = { "image/jpeg": "jpeg", "image/png": "png", "image/webp": "webp" };
  if (!formats[file.type]) throw new AnnouncementImageError("仅支持 JPG、PNG、WebP 图片。");
  if (!file.size || file.size > MAX_ANNOUNCEMENT_IMAGE_BYTES) throw new AnnouncementImageError("图片大小必须在 5MB 以内。", 413);
  const bytes = Buffer.from(await file.arrayBuffer());
  let output: Buffer;
  let width: number;
  let height: number;
  try {
    const image = sharp(bytes, { limitInputPixels: 4096 * 4096, animated: false });
    const metadata = await image.metadata();
    if (metadata.format !== formats[file.type] || !metadata.width || !metadata.height
      || metadata.width > 4096 || metadata.height > 4096 || (metadata.pages ?? 1) > 1) {
      throw new Error("invalid image");
    }
    // Decode and re-encode raster pixels; strip metadata and honor phone orientation.
    const result = await image.rotate().webp({ quality: 90 }).toBuffer({ resolveWithObject: true });
    output = result.data;
    width = result.info.width;
    height = result.info.height;
  } catch {
    throw new AnnouncementImageError("图片无法解析，请使用宽高不超过 4096px 的单帧 JPG、PNG 或 WebP 图片。");
  }
  const filename = `${createHash("sha256").update(output).digest("hex")}.webp`;
  const destination = announcementImagePath(filename);
  await fs.mkdir(path.dirname(destination), { recursive: true, mode: 0o700 });
  const temporary = `${destination}.${randomUUID()}.tmp`;
  try {
    await fs.writeFile(temporary, output, { flag: "wx", mode: 0o600 });
    // Publish complete, immutable files, including concurrent duplicate uploads.
    try { await fs.link(temporary, destination); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error; }
  } finally { await fs.unlink(temporary).catch(() => {}); }
  return { url: `${announcementImagePrefix}${filename}`, width, height };
}
