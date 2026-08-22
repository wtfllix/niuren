import QRCode from "qrcode";
import type { TournamentRound } from "@/lib/games";
import type { PersonSummary } from "@/lib/types";

export type GamePoster = {
  blob: Blob;
  width: number;
  height: number;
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

function drawCover(
  context: CanvasRenderingContext2D,
  image: HTMLImageElement | undefined,
  x: number,
  y: number,
  size: number,
  radius = 14,
) {
  context.save();
  roundedRect(context, x, y, size, size, radius);
  context.clip();
  if (image) {
    const scale = Math.max(size / image.naturalWidth, size / image.naturalHeight);
    const sourceWidth = size / scale;
    const sourceHeight = size / scale;
    context.drawImage(
      image,
      (image.naturalWidth - sourceWidth) / 2,
      (image.naturalHeight - sourceHeight) / 2,
      sourceWidth,
      sourceHeight,
      x,
      y,
      size,
      size,
    );
  } else {
    const gradient = context.createLinearGradient(x, y, x + size, y + size);
    gradient.addColorStop(0, "#e8dfcc");
    gradient.addColorStop(1, "#c7b9a2");
    context.fillStyle = gradient;
    context.fillRect(x, y, size, size);
    context.fillStyle = "rgba(39,51,74,.52)";
    context.font = '600 18px "PingFang SC", sans-serif';
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillText("暂无照片", x + size / 2, y + size / 2);
  }
  context.restore();
  context.strokeStyle = "rgba(39,51,74,.3)";
  context.lineWidth = 2;
  roundedRect(context, x, y, size, size, radius);
  context.stroke();
}

async function imageMap(people: PersonSummary[]) {
  const result = new Map<string, HTMLImageElement>();
  await Promise.all(people.map(async (person) => {
    if (!person.coverImage) return;
    try {
      result.set(person.id, await loadImage(person.coverImage));
    } catch {
      // Missing photos use a local placeholder and do not block sharing.
    }
  }));
  return result;
}

async function qrImage(url: string) {
  const dataUrl = await QRCode.toDataURL(url, {
    width: 260,
    margin: 1,
    errorCorrectionLevel: "H",
    color: { dark: "#223640", light: "#fffaf0" },
  });
  return loadImage(dataUrl);
}

function paintBackground(context: CanvasRenderingContext2D, width: number, height: number) {
  const background = context.createLinearGradient(0, 0, width, height);
  background.addColorStop(0, "#fff9ed");
  background.addColorStop(.6, "#f8eedb");
  background.addColorStop(1, "#eddfc5");
  context.fillStyle = background;
  context.fillRect(0, 0, width, height);
  context.fillStyle = "rgba(117,88,47,.04)";
  for (let y = 7; y < height; y += 12) context.fillRect(0, y, width, 1);
}

function paintHeader(
  context: CanvasRenderingContext2D,
  width: number,
  title: string,
  subtitle: string,
  qr: HTMLImageElement,
) {
  const gradient = context.createLinearGradient(50, 0, width - 50, 0);
  gradient.addColorStop(0, "#2d4958");
  gradient.addColorStop(1, "#223640");
  context.fillStyle = gradient;
  roundedRect(context, 50, 42, width - 100, 152, 24);
  context.fill();

  context.fillStyle = "#fffaf0";
  context.font = '900 46px "PingFang SC", "Microsoft YaHei", sans-serif';
  context.textAlign = "left";
  context.textBaseline = "alphabetic";
  context.fillText(title, 88, 108);
  context.fillStyle = "#91ddd0";
  context.font = '700 20px "PingFang SC", "Microsoft YaHei", sans-serif';
  context.fillText(subtitle, 90, 150);

  context.fillStyle = "#fffaf0";
  roundedRect(context, width - 181, 55, 124, 124, 12);
  context.fill();
  context.drawImage(qr, width - 170, 66, 102, 102);
}

function paintFooter(context: CanvasRenderingContext2D, width: number, y: number) {
  context.fillStyle = "#263a45";
  context.fillRect(50, y, width - 100, 2);
  context.fillStyle = "#a44f3f";
  context.font = '800 18px "PingFang SC", "Microsoft YaHei", sans-serif';
  context.textAlign = "right";
  context.textBaseline = "middle";
  context.fillText("来源：牛人探花  niu123.net", width - 50, y + 42);
}

function canvasBlob(canvas: HTMLCanvasElement) {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("分享图片生成失败。")), "image/png");
  });
}

export async function generateBlindGamePoster(
  rankedPeople: PersonSummary[],
  seed: string,
): Promise<GamePoster> {
  const width = 1080;
  const height = 1320;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("当前浏览器无法生成分享图片。");
  const [images, qr] = await Promise.all([
    imageMap(rankedPeople),
    qrImage(`https://niu123.net/games/blind?seed=${encodeURIComponent(seed)}`),
  ]);
  paintBackground(context, width, height);
  paintHeader(context, width, "牛人探花 · 盲排挑战", "不知道下一位是谁，你会怎么排？", qr);

  rankedPeople.forEach((person, index) => {
    const y = 222 + index * 190;
    context.fillStyle = index % 2 ? "rgba(250,243,230,.88)" : "rgba(255,251,242,.92)";
    roundedRect(context, 70, y, width - 140, 166, 16);
    context.fill();
    context.strokeStyle = "rgba(39,51,74,.2)";
    context.lineWidth = 2;
    roundedRect(context, 70, y, width - 140, 166, 16);
    context.stroke();

    context.fillStyle = index === 0 ? "#ec655d" : "#2b4350";
    context.font = '900 54px "PingFang SC", sans-serif';
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillText(String(index + 1), 135, y + 83);
    drawCover(context, images.get(person.id), 205, y + 18, 130);
    context.fillStyle = "#27334a";
    context.font = '850 32px "PingFang SC", "Microsoft YaHei", sans-serif';
    context.textAlign = "left";
    context.fillText(person.name, 370, y + 84, 520);
  });

  paintFooter(context, width, 1192);
  return { blob: await canvasBlob(canvas), width, height };
}

export async function generateBracketGamePoster(
  champion: PersonSummary,
  rounds: TournamentRound[],
  people: PersonSummary[],
  seed: string,
): Promise<GamePoster> {
  const width = 1080;
  const matchCount = rounds.reduce((sum, round) => sum + round.matches.length, 0);
  const height = 570 + rounds.length * 54 + matchCount * 88 + 110;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("当前浏览器无法生成分享图片。");
  const byId = new Map(people.map((person) => [person.id, person]));
  const [images, qr] = await Promise.all([
    imageMap(people),
    qrImage(`https://niu123.net/games/bracket?seed=${encodeURIComponent(seed)}`),
  ]);
  paintBackground(context, width, height);
  paintHeader(context, width, "牛人探花 · 冠军赛", "一路二选一，最后留下的是——", qr);

  context.fillStyle = "#f5ad55";
  roundedRect(context, 70, 220, width - 140, 284, 22);
  context.fill();
  context.fillStyle = "rgba(255,250,240,.9)";
  roundedRect(context, 82, 232, width - 164, 260, 16);
  context.fill();
  drawCover(context, images.get(champion.id), 116, 259, 206, 18);
  context.fillStyle = "#a44f3f";
  context.font = '900 24px "PingFang SC", sans-serif';
  context.textAlign = "left";
  context.textBaseline = "alphabetic";
  context.fillText("最终冠军", 368, 322);
  context.fillStyle = "#27334a";
  context.font = '900 48px "PingFang SC", "Microsoft YaHei", sans-serif';
  context.fillText(champion.name, 366, 393, 520);
  context.fillStyle = "#8b6b34";
  context.font = '700 19px "PingFang SC", sans-serif';
  context.fillText("扫码挑战同一组对阵", 368, 439);

  let y = 540;
  rounds.forEach((round, roundIndex) => {
    const participantCount = round.matches.length * 2 + round.byeIds.length;
    const label = participantCount <= 2 ? "决赛" : participantCount <= 4 ? "半决赛" : "八强赛";
    context.fillStyle = "#2b4350";
    context.font = '850 23px "PingFang SC", sans-serif';
    context.textAlign = "left";
    context.fillText(`${label} · 第 ${roundIndex + 1} 轮`, 78, y + 28);
    y += 52;
    round.matches.forEach((match) => {
      const left = byId.get(match.leftId);
      const right = byId.get(match.rightId);
      context.fillStyle = "rgba(255,250,240,.86)";
      roundedRect(context, 70, y, width - 140, 70, 12);
      context.fill();
      context.strokeStyle = "rgba(39,51,74,.18)";
      roundedRect(context, 70, y, width - 140, 70, 12);
      context.stroke();
      context.font = '750 21px "PingFang SC", sans-serif';
      context.textBaseline = "middle";
      context.textAlign = "right";
      context.fillStyle = match.winnerId === match.leftId ? "#a44f3f" : "#657077";
      context.fillText(left?.name ?? "—", 474, y + 35, 330);
      context.fillStyle = "#a98a54";
      context.textAlign = "center";
      context.fillText("VS", 540, y + 35);
      context.textAlign = "left";
      context.fillStyle = match.winnerId === match.rightId ? "#a44f3f" : "#657077";
      context.fillText(right?.name ?? "—", 606, y + 35, 330);
      y += 86;
    });
  });

  paintFooter(context, width, height - 88);
  return { blob: await canvasBlob(canvas), width, height };
}
