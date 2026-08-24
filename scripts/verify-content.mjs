import fs from "node:fs";
import path from "node:path";
import process from "node:process";

const root = process.cwd();
const people = JSON.parse(fs.readFileSync(path.join(root, "content/people.json"), "utf8"));
const music = JSON.parse(fs.readFileSync(path.join(root, "content/music.json"), "utf8"));
const homeMoments = JSON.parse(fs.readFileSync(path.join(root, "content/home-moments.json"), "utf8"));
const allowMissingAudio = process.env.ALLOW_MISSING_AUDIO_FILES === "true";
const errors = [];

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
for (const person of people) {
  const paths = [
    person.timelinePhoto,
    person.coverImage,
    ...person.videos.map((video) => video.coverImage),
  ].filter(Boolean);
  for (const imagePath of paths) {
    const filePath = publicFile(imagePath, "/images/");
    if (!filePath) continue;
    imageReferences.add(filePath);
    if (!fs.existsSync(filePath)) errors.push(`人物图片不存在：${imagePath}`);
  }
}

const peopleImageDirectory = path.join(root, "public/images/people");
for (const filePath of filesUnder(peopleImageDirectory)) {
  if (!imageReferences.has(filePath)) {
    errors.push(`人物图片未被引用：/${path.relative(path.join(root, "public"), filePath)}`);
  }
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
for (const moment of homeMoments.moments) {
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
  console.log(`内容完整性校验通过：${people.length} 位人物，${imageReferences.size} 张人物图片，${homeVideoReferences.size} 段首页视频及首帧，${music.tracks.length} 首音乐。`);
}
