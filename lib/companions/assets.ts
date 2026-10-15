import "server-only";
import fs from "node:fs/promises";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import sharp from "sharp";
import { companionDataRoot } from "./catalog";
import { companionSlug } from "./schema";
import { DEFAULT_COMPANION_ID, type Companion, type CompanionAssetKey } from "./types";
export type { CompanionAssetKey } from "./types";
export const MAX_COMPANION_IMAGE_BYTES = 5 * 1024 * 1024;
export const assetKeys = ["store", "active", "sleep"] as const;
// Historical immutable URLs remain readable, but cannot be new upload purposes.
export const companionAssetFilename = /^(store|active|sleep|idle|work)-[a-f0-9]{64}\.webp$/;
export function assetPath(id: string, file: string) {
  companionSlug.parse(id);
  if (!companionAssetFilename.test(file)) throw new Error("素材文件名无效。");
  return path.join(companionDataRoot(), "assets", id, file);
}
export async function uploadCompanionAsset(id: string, key: CompanionAssetKey, file: File) {
  companionSlug.parse(id);
  if (!assetKeys.includes(key) || !["image/png", "image/webp"].includes(file.type)) throw new Error("仅支持 PNG / WebP 图片。");
  if (!file.size || file.size > MAX_COMPANION_IMAGE_BYTES) throw new Error("图片大小必须在 5MB 以内。");
  const bytes = Buffer.from(await file.arrayBuffer());
  const image = sharp(bytes, { limitInputPixels: 4096 * 4096, animated: false });
  const metadata = await image.metadata();
  if ((file.type === "image/png" ? metadata.format !== "png" : metadata.format !== "webp")
    || !metadata.width || !metadata.height || metadata.width < 256 || metadata.height < 256
    || metadata.width > 4096 || metadata.height > 4096 || (metadata.pages ?? 1) > 1) throw new Error("图片必须为可解析的单帧 PNG / WebP，宽高 256～4096px。");
  if (key !== "store" && !metadata.hasAlpha) throw new Error("实际陪伴插画必须带透明通道，使用统一画布与锚点。");
  const output = await image.webp({ quality: 92 }).toBuffer();
  const hash = createHash("sha256").update(output).digest("hex");
  const filename = `${key}-${hash}.webp`;
  const destination = assetPath(id, filename);
  await fs.mkdir(path.dirname(destination), { recursive: true, mode: 0o700 });
  const temporary = `${destination}.${randomUUID()}.tmp`;
  try {
    const handle = await fs.open(temporary, "wx", 0o600);
    try { await handle.writeFile(output); await handle.sync(); } finally { await handle.close(); }
    try { await fs.link(temporary, destination); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error; }
  } finally { await fs.unlink(temporary).catch(() => {}); }
  return { url: `/api/companion-assets/${id}/${filename}`, width: metadata.width, height: metadata.height };
}
async function inspectAsset(product: Companion, key: CompanionAssetKey) {
  const url = product.assets[key];
  if (product.id === DEFAULT_COMPANION_ID && url.startsWith("/companion/cow/")) {
    return sharp(path.join(process.cwd(), "public", url.split("?")[0])).metadata();
  }
  const prefix = `/api/companion-assets/${product.id}/`;
  if (!url.startsWith(prefix)) throw new Error(`${key} 必须使用此公仔上传的素材。`);
  const file = url.slice(prefix.length);
  const readableKeys = key === "active" ? ["active", "work"] : [key];
  if (!readableKeys.some((purpose) => file.startsWith(`${purpose}-`))) throw new Error(`${key} 素材用途不匹配。`);
  const bytes = await fs.readFile(assetPath(product.id, file));
  const metadata = await sharp(bytes, { limitInputPixels: 4096 * 4096 }).metadata();
  await sharp(bytes).stats(); // Decode pixels, not just the file header.
  return metadata;
}
export async function validatePublishedAssets(product: Companion) {
  const [store, active, sleep] = await Promise.all(assetKeys.map((key) => inspectAsset(product, key)));
  if (!store.width || !store.height) throw new Error("商店主图不可解析。");
  if (!active.width || !active.height || sleep.width !== active.width || sleep.height !== active.height) throw new Error("清醒、睡觉两张插画必须使用相同画布尺寸。");
  if ([active, sleep].some((m) => !m.hasAlpha)) throw new Error("实际陪伴插画必须带透明通道。");
}
