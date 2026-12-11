import fs from "node:fs";
import path from "node:path";
import process from "node:process";

const root = process.cwd();
const people = JSON.parse(fs.readFileSync(path.join(root, "content/people.json"), "utf8"));
const videos = JSON.parse(fs.readFileSync(path.join(root, "content/videos.json"), "utf8"));
const timelineEvents = JSON.parse(fs.readFileSync(path.join(root, "content/timeline-events.json"), "utf8"));
const music = JSON.parse(fs.readFileSync(path.join(root, "content/music.json"), "utf8"));
const homeMoments = JSON.parse(fs.readFileSync(path.join(root, "content/home-moments.json"), "utf8"));
const rankingCatalog = JSON.parse(fs.readFileSync(path.join(root, "content/ranking-items.json"), "utf8"));
const championsRosters = JSON.parse(fs.readFileSync(path.join(root, "content/vct-2026-champions-rosters.json"), "utf8"));
const allowMissingAudio = process.env.ALLOW_MISSING_AUDIO_FILES === "true";
const errors = [];

const championsTeams = new Set([
  "TYLOO", "JD Gaming", "EDward Gaming", "Xi Lai Gaming",
  "Global Esports", "Nongshim RedForce", "Paper Rex", "T1",
  "Karmine Corp", "Team Liquid", "FUT Esports", "Team Vitality",
  "100 Thieves", "LOUD", "NRG", "G2 Esports",
]);
const rosterRoles = ["duelist", "controller", "flex", "initiator", "sentinel"];
const rosterTeams = new Set();
for (const entry of championsRosters) {
  if (!championsTeams.has(entry.team)) errors.push(`冠军赛阵容包含未知队伍：${String(entry.team)}`);
  if (rosterTeams.has(entry.team)) errors.push(`冠军赛阵容队伍重复：${entry.team}`);
  rosterTeams.add(entry.team);
  if (!["VCT CN", "VCT Pacific", "VCT EMEA", "VCT Americas"].includes(entry.league)) {
    errors.push(`冠军赛队伍“${entry.team}”赛区无效：${String(entry.league)}`);
  }
  for (const role of rosterRoles) {
    const player = entry.players?.[role];
    if (!player || typeof player.id !== "string" || !player.id.trim() || typeof player.name !== "string" || !player.name.trim()) {
      errors.push(`冠军赛队伍“${entry.team}”缺少 ${role} 选手资料`);
    }
  }
  for (const [label, coach] of [["主教练", entry.headCoach], ["助理教练", entry.assistantCoach]]) {
    if (!coach || typeof coach.id !== "string" || !coach.id.trim() || typeof coach.name !== "string" || !coach.name.trim()) {
      errors.push(`冠军赛队伍“${entry.team}”缺少${label}资料`);
    }
  }
  if (typeof entry.source !== "string" || !entry.source.startsWith("https://")) {
    errors.push(`冠军赛队伍“${entry.team}”缺少 HTTPS 资料来源`);
  }
}
for (const team of championsTeams) {
  if (!rosterTeams.has(team)) errors.push(`冠军赛队伍缺少阵容：${team}`);
}

function publicFile(publicPath, expectedPrefix) {
  if (typeof publicPath !== "string" || !publicPath.startsWith(expectedPrefix)) {
    errors.push(`公开路径无效：${String(publicPath)}`);
    return null;
  }
  const relativePath = publicPath.slice(1);
  const resolved = path.resolve(root, "public", relativePath.replace(/^public\//, ""));
  const publicRoot = path.resolve(root, "public");
  if (!resolved.startsWith(`${publicRoot}${path.sep}`)) {
    errors.push(`公开路径越界：${publicPath}`);
    return null;
  }
  return resolved;
}

function filesUnder(directory) {
  if (!fs.existsSync(directory)) return [];
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const filePath = path.join(directory, entry.name);
    return entry.isDirectory() ? filesUnder(filePath) : [filePath];
  });
}

const imageReferences = new Set();
const rankingImageReferences = new Set();
const rankingBoardIds = new Set();
let rankingItemCount = 0;
for (const board of rankingCatalog.boards ?? []) {
  if (rankingBoardIds.has(board.id)) errors.push(`榜单 ID 重复：${board.id}`);
  rankingBoardIds.add(board.id);
  const rankingItemIds = new Set();
  for (const item of board.items ?? []) {
    rankingItemCount += 1;
    if (rankingItemIds.has(item.id)) errors.push(`榜单“${board.title}”的候选项 ID 重复：${item.id}`);
    rankingItemIds.add(item.id);
    if (!item.image) continue;
    const filePath = publicFile(item.image, "/images/ranking/");
    if (!filePath) continue;
    rankingImageReferences.add(filePath);
    if (!fs.existsSync(filePath)) errors.push(`夯拉榜图片不存在：${item.image}`);
  }
}

const rankingImageDirectory = path.join(root, "public/images/ranking");
for (const filePath of filesUnder(rankingImageDirectory)) {
  if (!rankingImageReferences.has(filePath)) {
    errors.push(`夯拉榜图片未被引用：/${path.relative(path.join(root, "public"), filePath)}`);
  }
}

for (const person of people) {
  const paths = [
    person.timelinePhoto,
    person.coverImage,
  ].filter(Boolean);
  for (const imagePath of paths) {
    const filePath = publicFile(imagePath, "/images/");
    if (!filePath) continue;
    imageReferences.add(filePath);
    if (!fs.existsSync(filePath)) errors.push(`人物图片不存在：${imagePath}`);
  }
}

const knownVideoIds = new Set();
const knownBvids = new Set();
for (const video of videos) {
  if (knownVideoIds.has(video.id)) errors.push(`视频 ID 重复：${video.id}`);
  if (knownBvids.has(video.bvid)) errors.push(`BVID 重复：${video.bvid}`);
  knownVideoIds.add(video.id);
  knownBvids.add(video.bvid);
  if (video.coverImage) {
    const filePath = publicFile(video.coverImage, "/images/");
    if (filePath) {
      imageReferences.add(filePath);
      if (!fs.existsSync(filePath)) errors.push(`视频封面不存在：${video.coverImage}`);
    }
  }
}
for (const person of people) {
  for (const videoId of person.videoIds) {
    if (!knownVideoIds.has(videoId)) errors.push(`人物“${person.name}”引用了不存在的视频：${videoId}`);
  }
}
const eventIds = new Set();
for (const event of timelineEvents) {
  if (eventIds.has(event.id)) errors.push(`行程 ID 重复：${event.id}`);
  eventIds.add(event.id);
  const imagePath = publicFile(event.timelinePhoto, "/images/");
  if (imagePath) {
    imageReferences.add(imagePath);
    if (!fs.existsSync(imagePath)) errors.push(`行程图片不存在：${event.timelinePhoto}`);
  }
  for (const image of [event.journeyArtwork, event.journeyThumbnail]) {
    if (!image) continue;
    const artworkPath = publicFile(image, "/images/");
    if (!artworkPath) continue;
    imageReferences.add(artworkPath);
    if (!fs.existsSync(artworkPath)) errors.push(`行程 Journey 图片不存在：${image}`);
  }
  for (const videoId of event.videoIds) {
    if (!knownVideoIds.has(videoId)) errors.push(`行程“${event.title}”引用了不存在的视频：${videoId}`);
  }
}

const peopleImageDirectory = path.join(root, "public/images/people");
for (const filePath of filesUnder(peopleImageDirectory)) {
  if (!imageReferences.has(filePath)) {
    errors.push(`人物图片未被引用：/${path.relative(path.join(root, "public"), filePath)}`);
  }
}

const eventImageDirectory = path.join(root, "public/images/events");
for (const filePath of filesUnder(eventImageDirectory)) {
  if (!imageReferences.has(filePath)) errors.push(`行程图片未被引用：/${path.relative(path.join(root, "public"), filePath)}`);
}

const eventStickerDirectory = path.join(root, "public/images/account/honors/events");
const eventStickerIds = new Set(timelineEvents.map((event) => event.id));
for (const event of timelineEvents) {
  const stickerPath = path.join(eventStickerDirectory, `${event.id}.webp`);
  if (!fs.existsSync(stickerPath)) {
    errors.push(`行程活动贴纸不存在：/images/account/honors/events/${event.id}.webp`);
    continue;
  }
  imageReferences.add(stickerPath);
}
for (const filePath of filesUnder(eventStickerDirectory)) {
  const stickerId = path.basename(filePath, path.extname(filePath));
  if (!eventStickerIds.has(stickerId)) {
    errors.push(`活动贴纸没有对应行程：/${path.relative(path.join(root, "public"), filePath)}`);
  }
}

const videoImageDirectory = path.join(root, "public/images/videos");
for (const filePath of filesUnder(videoImageDirectory)) {
  if (!imageReferences.has(filePath)) errors.push(`视频封面未被引用：/${path.relative(path.join(root, "public"), filePath)}`);
}

const audioReferences = new Set();
for (const track of music.tracks) {
  const filePath = publicFile(track.src, "/audio/");
  if (!filePath) continue;
  audioReferences.add(filePath);
  if (!allowMissingAudio && !fs.existsSync(filePath)) errors.push(`音乐文件不存在：${track.src}`);
}

if (!allowMissingAudio) {
  const audioDirectory = path.join(root, "public/audio");
  for (const filePath of filesUnder(audioDirectory)) {
    if (path.basename(filePath) === ".gitkeep") continue;
    if (!audioReferences.has(filePath)) {
      errors.push(`音乐文件未被引用：/${path.relative(path.join(root, "public"), filePath)}`);
    }
  }
}

const homeVideoReferences = new Set();
const homePosterReferences = new Set();
if (homeMoments.promotion) {
  const promotionImage = publicFile(homeMoments.promotion.imageSrc, "/images/");
  if (promotionImage && !fs.existsSync(promotionImage)) errors.push(`首页活动海报不存在：${homeMoments.promotion.imageSrc}`);
}
for (const moment of homeMoments.moments) {
  if (!knownVideoIds.has(moment.videoId)) errors.push(`首页精选“${moment.shortTitle}”引用了不存在的视频：${moment.videoId}`);
  const filePath = publicFile(moment.videoSrc, "/videos/home/");
  if (filePath) {
    homeVideoReferences.add(filePath);
    if (!fs.existsSync(filePath)) errors.push(`首页视频不存在：${moment.videoSrc}`);
  }
  const posterPath = publicFile(moment.posterSrc, "/images/home-videos/");
  if (posterPath) {
    homePosterReferences.add(posterPath);
    if (!fs.existsSync(posterPath)) errors.push(`首页视频首帧不存在：${moment.posterSrc}`);
  }
}

const homeVideoDirectory = path.join(root, "public/videos/home");
for (const filePath of filesUnder(homeVideoDirectory)) {
  if (!homeVideoReferences.has(filePath)) {
    errors.push(`首页视频未被引用：/${path.relative(path.join(root, "public"), filePath)}`);
  }
}

const homePosterDirectory = path.join(root, "public/images/home-videos");
for (const filePath of filesUnder(homePosterDirectory)) {
  if (!homePosterReferences.has(filePath)) {
    errors.push(`首页视频首帧未被引用：/${path.relative(path.join(root, "public"), filePath)}`);
  }
}

if (errors.length) {
  console.error(["内容完整性校验失败：", ...errors.map((error) => `- ${error}`)].join("\n"));
  process.exitCode = 1;
} else {
  console.log(`内容完整性校验通过：${people.length} 位人物，${rankingCatalog.boards.length} 个榜单及 ${rankingItemCount} 个候选项，${timelineEvents.length} 个行程节点，${videos.length} 条视频资料，${imageReferences.size} 张内容图片，${homeVideoReferences.size} 段首页视频及首帧，${music.tracks.length} 首音乐，${championsRosters.length} 支冠军赛队伍阵容。`);
}
