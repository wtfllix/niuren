import { readFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

/**
 * Validate the exported combo sprites (alpha, white edge, transparent holes,
 * dark-fringe check) and render a 2/5/10/12/100 layout sheet for review.
 */
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dir = path.join(root, "public/images/games/merge-calf/effects/combo-v1");
const manifest = JSON.parse(await readFile(path.join(dir, "manifest.json"), "utf8"));
const sizes = new Map(manifest.assets.map((asset) => [asset.id, asset]));
const artifacts = path.join(root, "artifacts");
await mkdir(artifacts, { recursive: true });

const checks = [];
for (const asset of manifest.assets) {
  const file = path.join(dir, asset.file);
  const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const alphaAt = (x, y) => data[(y * info.width + x) * 4 + 3];
  const pixelAt = (x, y) => {
    const offset = (y * info.width + x) * 4;
    return [data[offset], data[offset + 1], data[offset + 2], data[offset + 3]];
  };
  let transparent = 0, white = 0, dark = 0, opaque = 0;
  for (let offset = 0; offset < data.length; offset += 4) {
    const [r, g, b, a] = [data[offset], data[offset + 1], data[offset + 2], data[offset + 3]];
    if (a < 16) transparent++;
    if (a > 200) {
      opaque++;
      if (r > 238 && g > 232 && b > 220) white++;
      if (r < 40 && g < 40 && b < 40) dark++;
    }
  }
  const corners = [alphaAt(0, 0), alphaAt(info.width - 1, 0), alphaAt(0, info.height - 1), alphaAt(info.width - 1, info.height - 1)];
  const center = pixelAt(Math.floor(info.width / 2), Math.floor(info.height / 2));
  const result = {
    id: asset.id,
    size: `${info.width}x${info.height}`,
    bytes: (await readFile(file)).length,
    alpha: corners.every((value) => value < 40),
    corners,
    transparentRatio: +(transparent / (info.width * info.height)).toFixed(3),
    whiteRatio: +(white / Math.max(1, opaque)).toFixed(3),
    darkRatio: +(dark / Math.max(1, opaque)).toFixed(3),
    centerAlpha: center[3],
  };
  if (!result.alpha) throw new Error(`${asset.id} has opaque corners`);
  if (result.darkRatio > 0.02) throw new Error(`${asset.id} has a dark fringe/background`);
  if (result.transparentRatio < 0.12) throw new Error(`${asset.id} lost its transparent background`);
  if (result.whiteRatio < 0.02) throw new Error(`${asset.id} lost its white outline`);
  if (asset.id === "digit-0" && result.centerAlpha > 16) throw new Error("digit-0 counter was filled");
  checks.push(result);
}

// --- layout sheet -----------------------------------------------------------
const UNITS = { digitHeight: 100, labelHeight: 92, multiplyHeight: 60, gap: 5, maxHeight: 52, boardWidth: 480 };
function layout(count) {
  const ids = ["combo-label", "multiply", ...String(count).split("").map((digit) => `digit-${digit}`)];
  const units = ids.map((id) => id === "combo-label" ? UNITS.labelHeight : id === "multiply" ? UNITS.multiplyHeight : UNITS.digitHeight);
  const ratios = ids.map((id, index) => units[index] * sizes.get(id).width / sizes.get(id).height);
  const total = ratios.reduce((sum, value) => sum + value, 0) + UNITS.gap * (ids.length - 1);
  const scale = Math.min(UNITS.maxHeight / 100, UNITS.boardWidth * 0.7 / total);
  const height = 100 * scale;
  let x = -total * scale / 2;
  const parts = ids.map((id, index) => {
    const part = { id, left: x, height: units[index] * scale, width: ratios[index] * scale };
    x += part.width + UNITS.gap * scale;
    return part;
  });
  return { width: total * scale, height, parts };
}

// Keep in sync with COMBO_RAY in lib/merge-calf/browser/combo-layout.ts.
const RAY = { heightRatio: 0.8, gapRatio: 0.08, centerRatio: 1.02, overshoot: 1.08, margin: 8 };
function rayFor(parts) {
  const digit = parts.at(-1);
  if (!digit) return null;
  const gap = digit.height * RAY.gapRatio;
  const height = digit.height * RAY.heightRatio;
  const width = height * (sizes.get("burst-rays").width / sizes.get("burst-rays").height);
  const left = digit.left + digit.width + gap;
  if (UNITS.boardWidth / 2 + (left + width) * RAY.overshoot > UNITS.boardWidth - RAY.margin) return null;
  return { left, top: -digit.height * RAY.centerRatio - height / 2, width, height };
}

const counts = [2, 5, 10, 12, 100];
const width = 1200;
const rowHeight = 132;
const height = 48 + counts.length * rowHeight;
const backgrounds = ["#fffaf0", "#20344e", "#f3efe4", "#fffaf0", "#20344e"];
const rows = counts.map((count, index) => {
  const y = 48 + index * rowHeight;
  return { count, y, baseline: y + 94, layout: layout(count) };
});
if (rows.some((row) => row.layout.width > 480 * 0.7 + 0.01 || row.layout.height > 52.01)) throw new Error("layout overflow");

const svgRows = rows.map((row, index) => `<rect x="0" y="${row.y - 18}" width="${width}" height="${rowHeight}" fill="${backgrounds[index]}"/>
  <text x="34" y="${row.y + 34}" font-family="system-ui,sans-serif" font-size="22" font-weight="700" fill="${index % 2 ? "#dce8f2" : "#5d7488"}">x${row.count}</text>
  <line x1="0" y1="${row.y - 18}" x2="${width}" y2="${row.y - 18}" stroke="${index % 2 ? "#35506b" : "#e5ded0"}"/>`).join("");
const base = sharp({ create: { width, height, channels: 4, background: "#fffaf0" } });
const composites = [{ input: Buffer.from(`<svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">${svgRows}</svg>`), left: 0, top: 0 }];
for (const row of rows) {
  const rays = row.count >= 5 ? rayFor(row.layout.parts) : null;
  if (rays) {
    const buffer = await sharp(path.join(dir, "burst-rays.png"))
      .resize({ width: Math.max(1, Math.round(rays.width)), height: Math.max(1, Math.round(rays.height)), fit: "fill" })
      .png().toBuffer();
    composites.push({ input: buffer, left: Math.round(width / 2 + rays.left), top: Math.round(row.baseline + rays.top) });
  }
  for (const part of row.layout.parts) {
    const buffer = await sharp(path.join(dir, `${part.id}.png`))
      .resize({ width: Math.max(1, Math.round(part.width)), height: Math.max(1, Math.round(part.height)), fit: "fill" })
      .png().toBuffer();
    composites.push({ input: buffer, left: Math.round(width / 2 + part.left), top: Math.round(row.baseline - part.height) });
  }
}
const output = path.join(artifacts, "merge-calf-combo-sheet.png");
await base.composite(composites).png({ compressionLevel: 9 }).toFile(output);

console.log(JSON.stringify({ checks, layout: rows.map((row) => ({ count: row.count, width: +row.layout.width.toFixed(1), height: +row.layout.height.toFixed(1) })), output }, null, 2));
