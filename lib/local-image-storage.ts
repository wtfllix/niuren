import "server-only";

import fs from "node:fs/promises";
import path from "node:path";

export const MAX_IMAGE_SIZE = 5 * 1024 * 1024;

const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const namePattern = /^[a-z0-9_-]+$/i;
const imageTypes = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/avif": "avif",
} as const;

export type SupportedImageType = keyof typeof imageTypes;

export function isSupportedImageType(value: string): value is SupportedImageType {
  return value in imageTypes;
}

function hasValidSignature(bytes: Uint8Array, type: SupportedImageType) {
  if (type === "image/jpeg") return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (type === "image/png") return bytes.slice(0, 8).every((value, index) => value === [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a][index]);
  if (type === "image/webp") {
    return new TextDecoder().decode(bytes.slice(0, 4)) === "RIFF" && new TextDecoder().decode(bytes.slice(8, 12)) === "WEBP";
  }
  const brand = new TextDecoder().decode(bytes.slice(8, 12));
  return new TextDecoder().decode(bytes.slice(4, 8)) === "ftyp" && ["avif", "avis"].includes(brand);
}

async function storeImage({
  bytes,
  mimeType,
  slug,
  imageName,
  collection,
}: {
  bytes: Uint8Array;
  mimeType: SupportedImageType;
  slug: string;
  imageName: string;
  collection: "people" | "events" | "videos" | "ranking" | "home-promotions";
}) {
  if (!slugPattern.test(slug) || !namePattern.test(imageName)) {
    throw new Error("请先填写有效的页面短地址。");
  }
  if (!bytes.length || bytes.length > MAX_IMAGE_SIZE) throw new Error("图片不能超过 5MB。");
  if (!hasValidSignature(bytes, mimeType)) throw new Error("图片内容与文件格式不匹配。");

  const publicDirectory = path.resolve(process.cwd(), "public", "images", collection);
  const itemDirectory = path.resolve(publicDirectory, slug);
  if (path.dirname(itemDirectory) !== publicDirectory) {
    throw new Error("图片目录校验失败。操作已停止。");
  }

  await fs.mkdir(itemDirectory, { recursive: true, mode: 0o700 });
  const filename = `${imageName}-${Date.now()}.${imageTypes[mimeType]}`;
  const targetPath = path.resolve(itemDirectory, filename);
  if (path.dirname(targetPath) !== itemDirectory) {
    throw new Error("图片路径校验失败。操作已停止。");
  }
  await fs.writeFile(targetPath, bytes, { flag: "wx", mode: 0o600 });
  return `/images/${collection}/${slug}/${filename}`;
}

type StoreImageInput = Omit<Parameters<typeof storeImage>[0], "collection">;

export function storePersonImage(input: StoreImageInput) {
  return storeImage({ ...input, collection: "people" });
}

export function storeTimelineEventImage(input: StoreImageInput) {
  return storeImage({ ...input, collection: "events" });
}

export function storeVideoImage(input: StoreImageInput) {
  return storeImage({ ...input, collection: "videos" });
}

export function storeRankingImage(input: StoreImageInput) {
  return storeImage({ ...input, collection: "ranking" });
}

export function storeHomePromotionImage(input: StoreImageInput) {
  return storeImage({ ...input, collection: "home-promotions" });
}
