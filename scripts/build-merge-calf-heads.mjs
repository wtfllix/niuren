import sharp from "sharp";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = fileURLToPath(new URL("../", import.meta.url));
const config = JSON.parse(await readFile(path.join(root, "data/merge-calf/head-crops.json"), "utf8"));
const out = path.join(root, "public/games/merge-calf/heads");
const characters = path.join(root, "public/images/games/merge-calf/characters/cos-v1");
await mkdir(out, { recursive: true });
await mkdir(characters, { recursive: true });
const manifest = [];
const preview = [];
const diameter = config.content;
const radius = diameter / 2;
const circle = Buffer.from(`<svg width="${diameter}" height="${diameter}" xmlns="http://www.w3.org/2000/svg"><circle cx="${radius}" cy="${radius}" r="${radius}" fill="white"/></svg>`);
const border = Buffer.from(`<svg width="${diameter}" height="${diameter}" xmlns="http://www.w3.org/2000/svg"><circle cx="${radius}" cy="${radius}" r="${radius - config.border.width / 2}" fill="none" stroke="${config.border.color}" stroke-width="${config.border.width}"/></svg>`);
for (const [i, asset] of config.assets.entries()) {
  const source = asset.source.startsWith("/") ? asset.source : `/images/ranking/${asset.source}`;
  const input = path.join(root, "public", source.slice(1));
  // Preserve the original photo, including its background. Only select a
  // square portrait region, scale, clip to a circle, and add an inside border.
  const portrait = await sharp(input).extract(asset.crop).resize(diameter, diameter).ensureAlpha().png().toBuffer();
  const content = await sharp(portrait).composite([{ input: circle, blend: "dest-in" }, { input: border }]).png().toBuffer();
  const left = Math.floor((config.canvas - diameter) / 2);
  const top = left;
  const filename = asset.filename;
  const png = await sharp({ create: { width: config.canvas, height: config.canvas, channels: 4, background: "#00000000" } }).composite([{ input: content, left, top }]).png().toBuffer();
  await writeFile(path.join(characters, filename), png);
  manifest.push({ level: asset.level, name: asset.name, src: `/images/games/merge-calf/characters/cos-v1/${filename}`, width: config.canvas, height: config.canvas, contentBounds: { left, top, width: diameter, height: diameter }, source, sourceCrop: asset.crop, ...(asset.note ? { note: asset.note } : {}) });
  const thumb = await sharp(png).resize(200, 200).toBuffer();
  preview.push({ input: thumb, left: (i % 5) * 220 + 10, top: Math.floor(i / 5) * 250 + 10 });
  const label = Buffer.from(`<svg width="220" height="36" xmlns="http://www.w3.org/2000/svg"><text x="110" y="25" text-anchor="middle" font-family="sans-serif" font-size="19" fill="#263d50">${asset.level}. ${asset.name}</text></svg>`);
  preview.push({ input: label, left: (i % 5) * 220, top: Math.floor(i / 5) * 250 + 210 });
}
await writeFile(path.join(out, "manifest.json"), JSON.stringify({ composition: "circular-portrait", canvas: config.canvas, content: config.content, border: config.border, upright: true, assets: manifest }, null, 2) + "\n");
await writeFile(path.join(root, "data/merge-calf/characters.json"), JSON.stringify({ version: "cos-v1", sourceBoard: "牛人cos榜", levels: manifest.map((asset) => ({ level: asset.level, name: asset.name, source: asset.source, image: asset.src })) }, null, 2) + "\n");
await sharp({ create: { width: 1100, height: Math.ceil(config.assets.length / 5) * 250, channels: 3, background: "#e4edf2" } }).composite(preview).png().toFile(path.join(out, "preview.png"));
console.log(`Exported ${manifest.length} circular photo portraits to ${characters}; manifest.json and preview.png to ${out}`);
