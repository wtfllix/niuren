import QRCode from "qrcode";
import { rankingTiers, type RankingState } from "@/lib/ranking";
import type { PersonSummary } from "@/lib/types";

const POSTER_WIDTH = 1400;
const PAGE_PADDING = 64;
const HEADER_HEIGHT = 210;
const FOOTER_HEIGHT = 84;
const LABEL_WIDTH = 190;
const TABLE_COLUMNS = 5;
const CELL_HEIGHT = 200;
const PHOTO_SIZE = 142;
const TABLE_RADIUS = 22;

const tierColors: Record<string, { background: string; foreground: string }> = {
  hang: { background: "#f06f67", foreground: "#26364b" },
  top: { background: "#f5ad55", foreground: "#26364b" },
  excellent: { background: "#f4d576", foreground: "#26364b" },
  npc: { background: "#91c9bd", foreground: "#26364b" },
  la: { background: "#586574", foreground: "#f7f2e8" },
  unranked: { background: "#d8cbb5", foreground: "#26364b" },
};

type PosterRow = {
  id: string;
  label: string;
  personIds: string[];
};

export type RankingPoster = {
  blob: Blob;
  width: number;
  height: number;
};

type RankingPosterOptions = {
  title?: string;
  visitorCount?: number | null;
};

function roundedRect(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
) {
  const corner = Math.min(radius, width / 2, height / 2);
  context.beginPath();
  context.moveTo(x + corner, y);
  context.arcTo(x + width, y, x + width, y + height, corner);
  context.arcTo(x + width, y + height, x, y + height, corner);
  context.arcTo(x, y + height, x, y, corner);
  context.arcTo(x, y, x + width, y, corner);
  context.closePath();
}

function loadImage(source: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.decoding = "async";
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`图片加载失败：${source}`));
    image.src = source;
  });
}

function drawCoverImage(
  context: CanvasRenderingContext2D,
  image: HTMLImageElement,
  x: number,
  y: number,
  width: number,
  height: number,
) {
  const scale = Math.max(width / image.naturalWidth, height / image.naturalHeight);
  const sourceWidth = width / scale;
  const sourceHeight = height / scale;
  const sourceX = (image.naturalWidth - sourceWidth) / 2;
  const sourceY = (image.naturalHeight - sourceHeight) / 2;

  context.save();
  roundedRect(context, x, y, width, height, 12);
  context.clip();
  context.drawImage(image, sourceX, sourceY, sourceWidth, sourceHeight, x, y, width, height);
  context.restore();
}

function drawPlaceholder(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
) {
  const gradient = context.createLinearGradient(x, y, x + width, y + height);
  gradient.addColorStop(0, "#e8dfcc");
  gradient.addColorStop(1, "#c8bba5");
  context.fillStyle = gradient;
  roundedRect(context, x, y, width, height, 12);
  context.fill();
  context.fillStyle = "rgba(39,51,74,.55)";
  context.font = '600 21px "PingFang SC", "Microsoft YaHei", sans-serif';
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText("暂无照片", x + width / 2, y + height / 2);
}

function drawRankingWatermark(
  context: CanvasRenderingContext2D,
  centerX: number,
  centerY: number,
  radius: number,
  clipX: number,
  clipY: number,
  clipWidth: number,
  clipHeight: number,
) {
  const traceLooseCircle = (circleRadius: number, phase: number, verticalScale: number) => {
    const steps = 72;
    context.beginPath();
    for (let step = 0; step <= steps; step += 1) {
      const angle = step / steps * Math.PI * 2;
      const wobble = 1
        + Math.sin(angle * 3 + phase) * .022
        + Math.cos(angle * 5 - phase) * .012;
      const x = centerX + Math.cos(angle) * circleRadius * wobble;
      const y = centerY + Math.sin(angle) * circleRadius * wobble * verticalScale;
      if (step === 0) context.moveTo(x, y);
      else context.lineTo(x, y);
    }
    context.closePath();
  };

  context.save();
  context.beginPath();
  context.rect(clipX, clipY, clipWidth, clipHeight);
  context.clip();
  context.lineCap = "round";
  context.strokeStyle = "rgba(39,51,74,.05)";
  context.lineWidth = 6;
  traceLooseCircle(radius * .97, 2.1, 1.02);
  context.stroke();
  context.fillStyle = "rgba(39,51,74,.065)";
  context.font = `700 ${Math.round(radius * 1.23)}px "KaiTi", "STKaiti", serif`;
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.translate(centerX, centerY);
  context.rotate(-.1);
  context.fillText("牛", 0, radius * .07);
  context.restore();
}

function posterDate() {
  const parts = new Intl.DateTimeFormat("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}.${values.month}.${values.day}`;
}

export async function generateRankingPoster(
  board: RankingState,
  people: PersonSummary[],
  options: RankingPosterOptions = {},
): Promise<RankingPoster> {
  const peopleById = new Map(people.map((person) => [person.id, person]));
  const rows: PosterRow[] = rankingTiers.map((tier) => ({
    id: tier.id,
    label: tier.label,
    personIds: board[tier.id],
  }));
  if (board.unranked.length) {
    rows.push({ id: "unranked", label: "待排名", personIds: board.unranked });
  }

  const contentWidth = POSTER_WIDTH - PAGE_PADDING * 2;
  const laneWidth = contentWidth - LABEL_WIDTH;
  const cardsPerLine = TABLE_COLUMNS;
  const cellWidth = laneWidth / cardsPerLine;
  const rowHeights = rows.map((row) => {
    const lineCount = Math.max(1, Math.ceil(row.personIds.length / cardsPerLine));
    return lineCount * CELL_HEIGHT;
  });
  const posterHeight = HEADER_HEIGHT + rowHeights.reduce((sum, height) => sum + height, 0) + FOOTER_HEIGHT;

  const canvas = document.createElement("canvas");
  canvas.width = POSTER_WIDTH;
  canvas.height = posterHeight;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("当前浏览器无法创建分享图片。");

  const background = context.createLinearGradient(0, 0, POSTER_WIDTH, posterHeight);
  background.addColorStop(0, "#fff9ed");
  background.addColorStop(.55, "#f7eedc");
  background.addColorStop(1, "#efe2ca");
  context.fillStyle = background;
  context.fillRect(0, 0, POSTER_WIDTH, posterHeight);

  context.fillStyle = "rgba(117,88,47,.04)";
  for (let y = 6; y < posterHeight; y += 12) context.fillRect(0, y, POSTER_WIDTH, 1);

  const qrCodeDataUrl = await QRCode.toDataURL("https://niu123.net/ranking", {
    width: 240,
    margin: 1,
    errorCorrectionLevel: "H",
    color: { dark: "#223640", light: "#fffaf0" },
  });
  const qrCodeImage = await loadImage(qrCodeDataUrl);

  const headerGradient = context.createLinearGradient(PAGE_PADDING, 0, POSTER_WIDTH - PAGE_PADDING, 0);
  headerGradient.addColorStop(0, "#2d4958");
  headerGradient.addColorStop(1, "#223640");
  context.fillStyle = headerGradient;
  roundedRect(context, PAGE_PADDING, 48, contentWidth, 132, 24);
  context.fill();

  context.fillStyle = "#f7f2e8";
  context.textAlign = "left";
  context.textBaseline = "alphabetic";
  context.font = '900 52px "PingFang SC", "Microsoft YaHei", sans-serif';
  context.fillText(options.title ?? "CP互动排行榜", PAGE_PADDING + 38, 112);
  context.fillStyle = "#9adfd4";
  context.font = '700 20px "PingFang SC", "Microsoft YaHei", sans-serif';
  context.fillText(`从夯到拉 · 嘉宾排名  /  ${posterDate()}`, PAGE_PADDING + 40, 151);

  const qrBoxSize = 108;
  const qrBoxX = POSTER_WIDTH - PAGE_PADDING - qrBoxSize - 14;
  const qrBoxY = 60;
  context.fillStyle = "#fffaf0";
  roundedRect(context, qrBoxX, qrBoxY, qrBoxSize, qrBoxSize, 12);
  context.fill();
  context.drawImage(qrCodeImage, qrBoxX + 8, qrBoxY + 8, qrBoxSize - 16, qrBoxSize - 16);
  context.fillStyle = "#f7f2e8";
  context.font = '800 20px "PingFang SC", "Microsoft YaHei", sans-serif';
  context.textAlign = "right";
  context.textBaseline = "alphabetic";
  context.fillText("扫码制作同款榜单", qrBoxX - 18, 108);
  context.fillStyle = "#9adfd4";
  context.font = '700 17px "PingFang SC", "Microsoft YaHei", sans-serif';
  context.fillText("niu123.net/ranking", qrBoxX - 18, 139);

  const loadedImages = new Map<string, HTMLImageElement>();
  await Promise.all(people.map(async (person) => {
    if (!person.coverImage) return;
    try {
      loadedImages.set(person.id, await loadImage(person.coverImage));
    } catch {
      // A missing photo should not prevent the rest of the poster from being shared.
    }
  }));

  const tableHeight = rowHeights.reduce((sum, height) => sum + height, 0);
  const watermarkCenterX = PAGE_PADDING + LABEL_WIDTH + laneWidth / 2;
  const watermarkCenterY = HEADER_HEIGHT + tableHeight / 2;
  const watermarkRadius = Math.min(laneWidth * .18, tableHeight * .3, 220);
  let rowY = HEADER_HEIGHT;
  context.save();
  roundedRect(context, PAGE_PADDING, HEADER_HEIGHT, contentWidth, tableHeight, TABLE_RADIUS);
  context.clip();
  rows.forEach((row, rowIndex) => {
    const rowHeight = rowHeights[rowIndex];
    const colors = tierColors[row.id] ?? tierColors.unranked;
    context.fillStyle = colors.background;
    context.fillRect(PAGE_PADDING, rowY, LABEL_WIDTH, rowHeight);
    context.fillStyle = rowIndex % 2 === 0 ? "rgba(255,252,245,.86)" : "rgba(250,244,232,.8)";
    context.fillRect(PAGE_PADDING + LABEL_WIDTH, rowY, laneWidth, rowHeight);
    drawRankingWatermark(
      context,
      watermarkCenterX,
      watermarkCenterY,
      watermarkRadius,
      PAGE_PADDING + LABEL_WIDTH,
      rowY,
      laneWidth,
      rowHeight,
    );

    context.fillStyle = colors.foreground;
    context.font = `900 ${row.label.length >= 3 ? 36 : 46}px "PingFang SC", "Microsoft YaHei", sans-serif`;
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillText(row.label, PAGE_PADDING + LABEL_WIDTH / 2, rowY + rowHeight / 2);

    context.strokeStyle = "rgba(39,51,74,.18)";
    context.lineWidth = 2;
    context.beginPath();
    context.moveTo(PAGE_PADDING, rowY + rowHeight);
    context.lineTo(POSTER_WIDTH - PAGE_PADDING, rowY + rowHeight);
    context.stroke();

    row.personIds.forEach((personId, index) => {
      const person = peopleById.get(personId);
      if (!person) return;
      const column = index % cardsPerLine;
      const line = Math.floor(index / cardsPerLine);
      const cellX = PAGE_PADDING + LABEL_WIDTH + column * cellWidth;
      const cellY = rowY + line * CELL_HEIGHT;
      const photoX = cellX + (cellWidth - PHOTO_SIZE) / 2;
      const photoY = cellY + 13;

      const image = loadedImages.get(personId);
      if (image) drawCoverImage(context, image, photoX, photoY, PHOTO_SIZE, PHOTO_SIZE);
      else drawPlaceholder(context, photoX, photoY, PHOTO_SIZE, PHOTO_SIZE);

      context.strokeStyle = "rgba(39,51,74,.28)";
      context.lineWidth = 2;
      roundedRect(context, photoX, photoY, PHOTO_SIZE, PHOTO_SIZE, 12);
      context.stroke();

      context.fillStyle = "#27334a";
      context.font = '750 24px "PingFang SC", "Microsoft YaHei", sans-serif';
      context.textAlign = "center";
      context.textBaseline = "alphabetic";
      const visibleName = person.name.length > 8 ? `${person.name.slice(0, 8)}…` : person.name;
      context.fillText(visibleName, cellX + cellWidth / 2, cellY + 184, cellWidth - 18);
    });

    rowY += rowHeight;
  });
  context.restore();

  context.strokeStyle = "rgba(39,51,74,.42)";
  context.lineWidth = 2.5;
  roundedRect(context, PAGE_PADDING, HEADER_HEIGHT, contentWidth, tableHeight, TABLE_RADIUS);
  context.stroke();

  if (
    Number.isSafeInteger(options.visitorCount)
    && Number(options.visitorCount) > 0
  ) {
    const visitorCount = new Intl.NumberFormat("zh-CN").format(Number(options.visitorCount));
    const badgeX = PAGE_PADDING + 17;
    const badgeY = rowY + 54;
    context.fillStyle = "#a44f3f";
    context.beginPath();
    context.arc(badgeX, badgeY, 17, 0, Math.PI * 2);
    context.fill();
    context.fillStyle = "#fff8e9";
    context.font = '800 20px "KaiTi", "STKaiti", serif';
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillText("牛", badgeX, badgeY + 1);
    context.fillStyle = "#3f746c";
    context.font = '800 24px "PingFang SC", "Microsoft YaHei", sans-serif';
    context.textAlign = "left";
    context.fillText(`已有 ${visitorCount} 位小牛崽来过`, badgeX + 31, badgeY);
  }
  context.fillStyle = "#a44f3f";
  context.font = '850 28px "PingFang SC", "Microsoft YaHei", sans-serif';
  context.textAlign = "right";
  context.textBaseline = "middle";
  context.fillText("来源：三千牛棚  niu123.net", POSTER_WIDTH - PAGE_PADDING, rowY + 54);

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((result) => {
      if (result) resolve(result);
      else reject(new Error("分享图片生成失败。"));
    }, "image/png");
  });

  return { blob, width: POSTER_WIDTH, height: posterHeight };
}

export async function copyRankingPoster(blob: Blob) {
  if (!navigator.clipboard?.write || typeof ClipboardItem === "undefined") {
    throw new Error("当前浏览器不支持直接复制图片。");
  }
  await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
}
