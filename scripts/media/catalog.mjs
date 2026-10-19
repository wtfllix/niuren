import fs from "node:fs/promises";
import { createReadStream } from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";

export async function readStorage(root) {
  const storage = JSON.parse(await fs.readFile(path.join(root, "data/media-storage.json"), "utf8"));
  if (!/^[a-z0-9][a-z0-9-]+$/.test(storage.bucket) || !/^oss-[a-z0-9-]+$/.test(storage.region)) throw new Error("OSS 存储配置无效。");
  if (!Array.isArray(storage.deliveryBases) || storage.deliveryBases.length !== 2 || new Set(storage.deliveryBases).size !== 2) throw new Error("必须配置两条不同的加速线路。");
  for (const base of [...storage.deliveryBases, storage.origin]) {
    const url = new URL(base);
    if (url.protocol !== "https:" || url.username || url.password || url.pathname !== "/" || url.search || url.hash) throw new Error("媒体域名必须是没有路径或凭据的 HTTPS 地址。");
  }
  for (const limit of [storage.homeVideo?.maxWidth, storage.homeVideo?.fps, storage.homeVideo?.crf, storage.homeVideo?.maxBytes, storage.audio?.maxBytes]) {
    if (!Number.isSafeInteger(limit) || limit <= 0) throw new Error("媒体转码或大小限制无效。");
  }
  return storage;
}

const mimeTypes = {
  ".mp3": ["audio/mpeg", "audio/mp3"], ".m4a": ["audio/mp4", "audio/x-m4a"],
  ".ogg": ["audio/ogg", "application/ogg"], ".wav": ["audio/wav", "audio/x-wav", "audio/wave"],
  ".mp4": ["video/mp4"],
};

async function digests(file) {
  const sha256 = createHash("sha256"), md5 = createHash("md5");
  for await (const chunk of createReadStream(file)) { sha256.update(chunk); md5.update(chunk); }
  const md5Bytes = md5.digest();
  return { sha256: sha256.digest("hex"), md5: md5Bytes.toString("hex"), contentMd5: md5Bytes.toString("base64") };
}

export async function inventory(root, storage, { allowMissingAudio = false } = {}) {
  const read = async (name) => JSON.parse(await fs.readFile(path.join(root, "content", name), "utf8"));
  const [music, home] = await Promise.all([read("music.json"), read("home-moments.json")]);
  const references = [
    ...music.tracks.map((track) => ({ kind: "audio", url: track.src, title: track.title, active: music.enabled })),
    ...home.moments.map((moment) => ({ kind: "video", url: moment.videoSrc, title: moment.shortTitle, active: moment.enabled })),
  ];
  const publicRoot = await fs.realpath(path.join(root, "public"));
  const files = [], seen = new Set();
  for (const reference of references) {
    const { kind, url } = reference;
    if (typeof url !== "string" || !url.startsWith(kind === "audio" ? "/audio/" : "/videos/home/")
      || /[\\?#%\x00-\x1f]/.test(url)) throw new Error(`资源路径无效：${url}`);
    const segments = url.slice(1).split("/");
    if (segments.some((part) => !part || part === "." || part === "..")) throw new Error(`资源路径越界：${url}`);
    const file = path.resolve(publicRoot, ...segments);
    const expectedRoot = path.join(publicRoot, kind === "audio" ? "audio" : "videos/home") + path.sep;
    if (!file.startsWith(expectedRoot)) throw new Error(`资源路径越界：${url}`);
    const types = mimeTypes[path.extname(file).toLowerCase()];
    if (!types || (kind === "video") !== (path.extname(file).toLowerCase() === ".mp4")) throw new Error(`资源类型无效：${url}`);
    if (seen.has(url)) continue;
    seen.add(url);
    let realFile;
    try { realFile = await fs.realpath(file); }
    catch (error) {
      if (error.code === "ENOENT" && kind === "audio" && allowMissingAudio) continue;
      throw new Error(`资源文件不存在：${url}`);
    }
    if (!realFile.startsWith(expectedRoot)) throw new Error(`资源符号链接越界：${url}`);
    const stat = await fs.stat(realFile);
    if (!stat.isFile() || !stat.size) throw new Error(`资源文件为空或不是普通文件：${url}`);
    const maxBytes = (kind === "video" ? storage.homeVideo : storage.audio).maxBytes;
    if (stat.size > maxBytes) throw new Error(`资源过大：${url}（${(stat.size / 1048576).toFixed(2)} MiB，上限 ${(maxBytes / 1048576).toFixed(0)} MiB）；请压缩后使用新文件名。`);
    files.push({ ...reference, key: url.slice(1), file: realFile, bytes: stat.size, contentType: types[0], acceptedTypes: types, ...await digests(realFile) });
  }
  return files.sort((a, b) => a.url.localeCompare(b.url));
}

export async function writeManifest(root, storage, files, filename = ".local/media/manifest.json") {
  const destination = path.resolve(root, filename);
  await fs.mkdir(path.dirname(destination), { recursive: true });
  const manifest = { version: 1, bucket: storage.bucket, region: storage.region, deliveryBases: storage.deliveryBases,
    files: files.map((asset) => Object.fromEntries(Object.entries(asset).filter(([key]) => !["file", "acceptedTypes"].includes(key)))) };
  await fs.writeFile(destination, JSON.stringify(manifest, null, 2) + "\n");
  return destination;
}
