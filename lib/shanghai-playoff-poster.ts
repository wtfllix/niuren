import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { POSTER_LAYOUT, POSTER_SIZE, type PosterSlot } from "@/lib/shanghai-playoff-poster-layout";
import type { PlayoffPosterData, PosterTeam } from "@/lib/shanghai-playoff-poster-data";

const templatePath = path.join(process.cwd(), "public/images/shanghai-2026/playoff-share-template-clean.png");
const logoPrefix = "/images/shanghai-2026/teams/";
let templateBufferPromise: Promise<Buffer> | null = null;
const logoBuffers = new Map<string, Promise<Buffer>>();

function getTemplateBuffer() {
  if (!templateBufferPromise) {
    templateBufferPromise = readFile(templatePath).catch((error: unknown) => {
      templateBufferPromise = null;
      throw error;
    });
  }
  return templateBufferPromise;
}

function getLocalLogo(logo: string): Promise<Buffer> | null {
  const file = logo.startsWith(logoPrefix) ? logo.slice(logoPrefix.length) : "";
  if (!/^[a-z0-9-]+\.(png|webp|svg)$/i.test(file)) return null;
  const cached = logoBuffers.get(file);
  if (cached) return cached;
  const pending = readFile(path.join(process.cwd(), "public/images/shanghai-2026/teams", file))
    .catch((error: unknown) => {
      logoBuffers.delete(file);
      throw error;
    });
  logoBuffers.set(file, pending);
  return pending;
}

// Two existing team assets (EDG and NRG) are opaque PNGs with a black canvas.
// Clear only the black region connected to the image edge, preserving dark
// details enclosed within a logo such as the EDG mark.
async function clearOpaqueBlackCanvas(buffer: Buffer) {
  const metadata = await sharp(buffer).metadata();
  if (metadata.hasAlpha) return buffer;
  const { data, info } = await sharp(buffer).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width, height } = info;
  const isBlack = (pixel: number) => data[pixel] <= 40 && data[pixel + 1] <= 40 && data[pixel + 2] <= 40;
  if (!isBlack(0)) return buffer;
  const visited = new Uint8Array(width * height);
  const queue: number[] = [];
  const enqueue = (position: number) => {
    if (!visited[position] && isBlack(position * 4)) {
      visited[position] = 1;
      queue.push(position);
    }
  };
  for (let x = 0; x < width; x++) { enqueue(x); enqueue((height - 1) * width + x); }
  for (let y = 0; y < height; y++) { enqueue(y * width); enqueue(y * width + width - 1); }
  for (let index = 0; index < queue.length; index++) {
    const position = queue[index];
    data[position * 4 + 3] = 0;
    const x = position % width;
    const y = Math.floor(position / width);
    if (x > 0) enqueue(position - 1);
    if (x + 1 < width) enqueue(position + 1);
    if (y > 0) enqueue(position - width);
    if (y + 1 < height) enqueue(position + width);
  }
  return sharp(data, { raw: { width, height, channels: 4 } }).png().toBuffer();
}

export async function prepareTeamLogo(team: PosterTeam, slot: PosterSlot) {
  const original = getLocalLogo(team.logo);
  if (!original) return null;
  try {
    const transparent = await clearOpaqueBlackCanvas(await original);
    const trimmed = await sharp(transparent).trim({ background: { r: 0, g: 0, b: 0, alpha: 0 }, threshold: 10 }).png().toBuffer();
    const source = team.visual?.logoTint ? await applySolidTint(trimmed, team.visual.logoTint) : trimmed;
    const scale = Math.min(1.2, Math.max(0.7, team.visual?.logoScale ?? 1));
    const padding = Math.max(0, team.visual?.logoPadding ?? slot.logoPadding);
    const width = Math.round((slot.logoWidth - padding * 2) * scale);
    const height = Math.round((slot.logoHeight - padding * 2) * scale);
    const input = await sharp(source).resize({ width, height, fit: "inside", withoutEnlargement: false }).png().toBuffer();
    const metadata = await sharp(input).metadata();
    return { input, width: metadata.width!, height: metadata.height!, offsetY: team.visual?.logoOffsetY ?? 0 };
  } catch (error) {
    console.warn("上海淘汰赛海报 Logo 读取失败", { teamId: team.id, logo: team.logo, error });
    return null;
  }
}

export function escapeSvgText(value: string) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}

async function applySolidTint(buffer: Buffer, color: string) {
  const match = /^#([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(color);
  if (!match) throw new Error(`Invalid poster logo tint: ${color}`);
  const rgb = match.slice(1).map((channel) => Number.parseInt(channel, 16));
  const { data, info } = await sharp(buffer).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  for (let pixel = 0; pixel < data.length; pixel += 4) {
    if (data[pixel + 3] === 0) continue;
    data[pixel] = rgb[0];
    data[pixel + 1] = rgb[1];
    data[pixel + 2] = rgb[2];
  }
  return sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } }).png().toBuffer();
}

type SlotItem = { team: PosterTeam; slot: PosterSlot; index: number };

function nameWidth(value: string, fontSize: number) {
  return Array.from(value).reduce((width, character) => {
    if (/\s/.test(character)) return width + fontSize * 0.32;
    if (/[A-Z0-9]/.test(character)) return width + fontSize * 0.68;
    if (/[a-z.,'’\-]/.test(character)) return width + fontSize * 0.53;
    return width + fontSize;
  }, 0);
}

function lineCandidates(value: string) {
  const words = value.split(/\s+/).filter(Boolean);
  if (words.length > 1) return Array.from({ length: words.length - 1 }, (_, index) => [words.slice(0, index + 1).join(" "), words.slice(index + 1).join(" ")] as const);
  const characters = Array.from(value);
  return Array.from({ length: Math.max(0, characters.length - 1) }, (_, index) => [characters.slice(0, index + 1).join(""), characters.slice(index + 1).join("")] as const);
}

export function layoutTeamName(team: PosterTeam, slot: PosterSlot) {
  const preferred = team.shortName.trim() || team.name.trim();
  const fallback = team.name.trim() || preferred;
  const value = preferred.length <= 14 ? preferred : fallback;
  const baseSize = Math.round(slot.nameFontSize * Math.min(1.12, Math.max(0.82, team.visual?.textScale ?? 1)));
  if (nameWidth(value, baseSize) <= slot.nameMaxWidth) return { lines: [value], fontSize: baseSize };
  const candidates = lineCandidates(value);
  for (let fontSize = baseSize; fontSize >= slot.nameMinFontSize; fontSize--) {
    const fitting = candidates.filter((lines) => lines.every((line) => nameWidth(line, fontSize) <= slot.nameMaxWidth));
    if (fitting.length) {
      const lines = fitting.sort((a, b) => Math.abs(nameWidth(a[0], fontSize) - nameWidth(a[1], fontSize)) - Math.abs(nameWidth(b[0], fontSize) - nameWidth(b[1], fontSize)))[0];
      return { lines: [...lines], fontSize };
    }
  }
  for (let fontSize = baseSize - 1; fontSize >= slot.nameMinFontSize; fontSize--) {
    if (nameWidth(value, fontSize) <= slot.nameMaxWidth) return { lines: [value], fontSize };
  }
  return { lines: [value], fontSize: slot.nameMinFontSize, textLength: slot.nameMaxWidth };
}

function textOverlay(items: SlotItem[], debug: boolean) {
  const names = items.map(({ team, slot }) => {
    const layout = layoutTeamName(team, slot);
    const firstBaseline = slot.nameCenterY - (layout.lines.length - 1) * slot.nameLineHeight / 2 + layout.fontSize * 0.35;
    const text = layout.lines.map((line, index) => `<text x="${slot.centerX}" y="${Math.round(firstBaseline + index * slot.nameLineHeight)}"${layout.textLength ? ` textLength="${layout.textLength}" lengthAdjust="spacingAndGlyphs"` : ""}>${escapeSvgText(line)}</text>`).join("");
    const lineLeft = slot.centerX - slot.underlineWidth / 2;
    return `<g fill="#003F3D" text-anchor="middle" font-family="DejaVu Sans, Arial, sans-serif" font-size="${layout.fontSize}" font-weight="750">${text}</g><path d="M${lineLeft} ${slot.underlineY}h${slot.underlineWidth}" stroke="#B58B42" stroke-width="2" stroke-linecap="round" opacity=".58"/>`;
  }).join("");
  const guides = debug ? items.map(({ slot, index }) => {
    const x = slot.centerX - slot.logoWidth / 2;
    const y = slot.centerY - slot.logoHeight / 2;
    const nameX = slot.centerX - slot.nameMaxWidth / 2;
    const nameY = slot.nameCenterY - slot.nameLineHeight;
    return `<g fill="none" stroke="#f0007b" stroke-width="2"><rect x="${x}" y="${y}" width="${slot.logoWidth}" height="${slot.logoHeight}"/><rect x="${nameX}" y="${nameY}" width="${slot.nameMaxWidth}" height="${slot.nameLineHeight * 2}"/><path d="M${slot.centerX - 8} ${slot.centerY}h16M${slot.centerX} ${slot.centerY - 8}v16"/></g><text x="${x}" y="${y - 4}" fill="#f0007b" font-size="17">${index + 1}</text>`;
  }).join("") : "";
  const brand = `<g font-family="Noto Sans CJK SC, DejaVu Sans, Arial, sans-serif"><text x="62" y="1633" fill="#003F3D" font-size="23" font-weight="800">三千牛棚</text><circle cx="176" cy="1626" r="3" fill="#B58B42"/><text x="190" y="1633" fill="#315F5B" font-size="18" font-weight="650" letter-spacing=".8">niu123.net</text></g>`;
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${POSTER_SIZE.width}" height="${POSTER_SIZE.height}" viewBox="0 0 ${POSTER_SIZE.width} ${POSTER_SIZE.height}">${names}${brand}${guides}</svg>`);
}

export async function renderShanghaiPlayoffPoster(data: PlayoffPosterData, options: { debug?: boolean } = {}): Promise<Buffer> {
  if (data.semifinalists.length !== 4 || data.finalists.length !== 2 || !data.champion) {
    throw new Error("淘汰赛海报数据不完整。");
  }
  const items: SlotItem[] = [
    ...data.semifinalists.map((team, index) => ({ team, slot: POSTER_LAYOUT.semifinalists[index], index })),
    ...data.finalists.map((team, index) => ({ team, slot: POSTER_LAYOUT.finalists[index], index: index + 4 })),
    { team: data.champion, slot: POSTER_LAYOUT.champion, index: 6 },
  ];
  const [template, ...logos] = await Promise.all([
    getTemplateBuffer(),
    ...items.map(({ team, slot }) => prepareTeamLogo(team, slot)),
  ]);
  const logoLayers = logos.flatMap((logo, index) => {
    if (!logo) return [];
    const { slot } = items[index];
    return [{ input: logo.input, left: Math.round(slot.centerX - logo.width / 2), top: Math.round(slot.centerY - logo.height / 2 + logo.offsetY) }];
  });
  return sharp(template).composite([
    ...logoLayers,
    { input: textOverlay(items, Boolean(options.debug)), left: 0, top: 0 },
  ]).png().toBuffer();
}
