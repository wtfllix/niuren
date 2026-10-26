import { mkdir, readFile, writeFile, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

/**
 * Export the merge-calf combo master pack to web-sized RGBA sprites.
 * The master pack stays outside public/; only the derived sprites are shipped.
 *
 * Usage:
 *   node scripts/export-merge-calf-combo-assets.mjs [--source <pack dir>]
 */
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sourceIndex = process.argv.indexOf("--source");
const source = path.resolve(sourceIndex >= 0 ? process.argv[sourceIndex + 1] : path.join(root, ".local/merge-calf-combo-v1/merge-calf-combo-v1"));
const target = path.join(root, "public/images/games/merge-calf/effects/combo-v1");
const manifest = JSON.parse(await readFile(path.join(source, "manifest.json"), "utf8"));

const heights = {
  "combo-label": 103,
  multiply: 67,
  digit: 112,
  "sparkle-star": 96,
  "merge-ring": 240,
  "burst-rays": 256,
};

await mkdir(target, { recursive: true });
const output = [];
let bytes = 0;
for (const asset of manifest.assets) {
  const height = heights[asset.role] ?? heights.digit;
  const [left, top, width, rectHeight] = asset.sourceRect;
  const image = sharp(path.join(source, asset.src))
    .extract({ left, top, width, height: rectHeight })
    .resize({ height, fit: "inside", withoutEnlargement: false, kernel: "lanczos3" })
    .png({ compressionLevel: 9, adaptiveFiltering: true, palette: false });
  const file = `${asset.id}.png`;
  const info = await image.toFile(path.join(target, file));
  const metadata = await sharp(path.join(target, file)).metadata();
  if (!metadata.hasAlpha) throw new Error(`${file} lost its alpha channel`);
  const size = (await stat(path.join(target, file))).size;
  bytes += size;
  output.push({
    id: asset.id,
    file,
    width: info.width,
    height: info.height,
    role: asset.role,
    bytes: size,
    // The exported image is already cropped, so its own full frame is the source.
    sourceRect: [0, 0, info.width, info.height],
  });
  console.log(`${file.padEnd(18)} ${String(info.width).padStart(4)}x${String(info.height).padEnd(4)} ${(size / 1024).toFixed(1)} KB`);
}

await writeFile(path.join(target, "manifest.json"), `${JSON.stringify({
  version: 1,
  derivedFrom: manifest.name,
  exportedAt: new Date().toISOString().slice(0, 10),
  layout: { ...manifest.layout, bounds: "exported full image" },
  assets: output,
}, null, 2)}\n`);

console.log(`\n${output.length} sprites, ${(bytes / 1024).toFixed(1)} KB total -> ${path.relative(root, target)}`);
