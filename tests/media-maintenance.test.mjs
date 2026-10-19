import { afterEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import OSS from "ali-oss";
import { inventory, readStorage, writeManifest } from "../scripts/media/catalog.mjs";
import { checkDelivery, compareObject, parseHeaders, verifyDelivery } from "../scripts/media/delivery.mjs";
import { createOssClient, syncMissing } from "../scripts/media/oss.mjs";

const roots = [];
afterEach(async () => { await Promise.all(roots.splice(0).map((root) => fs.rm(root, { recursive: true, force: true }))); });

async function fixture() {
  const root = await fs.mkdtemp(path.join(tmpdir(), "niuren-media-maintenance-"));
  roots.push(root);
  for (const name of ["content", "data", "public/audio", "public/videos/home"]) await fs.mkdir(path.join(root, name), { recursive: true });
  const storage = JSON.parse(await fs.readFile("data/media-storage.json", "utf8"));
  await fs.writeFile(path.join(root, "data/media-storage.json"), JSON.stringify(storage));
  const music = { enabled: true, tracks: [{ title: "中文歌曲", src: "/audio/中文歌曲-123.mp3" }] };
  const home = { moments: [{ shortTitle: "片段", videoSrc: "/videos/home/clip-123.mp4", enabled: true }] };
  await fs.writeFile(path.join(root, "content/music.json"), JSON.stringify(music));
  await fs.writeFile(path.join(root, "content/home-moments.json"), JSON.stringify(home));
  await fs.writeFile(path.join(root, "public/audio/中文歌曲-123.mp3"), "audio bytes");
  await fs.writeFile(path.join(root, "public/videos/home/clip-123.mp4"), "video bytes");
  return { root, storage, music, home };
}
const matched = (asset) => ({ "content-length": String(asset.bytes), "content-type": asset.contentType, etag: `"${asset.md5}"` });
const objectResult = (asset) => ({ res: { headers: matched(asset) } });
const absent = () => Object.assign(new Error("missing"), { status: 404, code: "NoSuchKey" });

describe("media inventory and source of truth", () => {
  it("includes referenced audio/video, Unicode keys and hashes, excluding unrelated files", async () => {
    const { root, storage } = await fixture();
    await fs.writeFile(path.join(root, "public/audio/unrelated.mp3"), "private unrelated file");
    const assets = await inventory(root, await readStorage(root));
    expect(assets).toHaveLength(2);
    expect(assets.map((x) => x.key)).toContain("audio/中文歌曲-123.mp3");
    expect(assets[0].sha256).toBe(createHash("sha256").update("audio bytes").digest("hex"));
    const manifest = JSON.parse(await fs.readFile(await writeManifest(root, storage, assets), "utf8"));
    expect(JSON.stringify(manifest)).not.toContain(root);
    expect(manifest.files[0]).toMatchObject({ bytes: 11, contentType: "audio/mpeg" });
  });

  it("refuses missing, empty, oversized and traversal sources before any upload", async () => {
    const { root, storage, music } = await fixture();
    await fs.unlink(path.join(root, "public/audio/中文歌曲-123.mp3"));
    await expect(inventory(root, storage)).rejects.toThrow("不存在");
    await fs.writeFile(path.join(root, "public/audio/中文歌曲-123.mp3"), "");
    await expect(inventory(root, storage)).rejects.toThrow("为空");
    await fs.writeFile(path.join(root, "public/audio/中文歌曲-123.mp3"), "audio bytes");
    await expect(inventory(root, { ...storage, homeVideo: { ...storage.homeVideo, maxBytes: 1 } })).rejects.toThrow("资源过大");
    for (const src of ["/audio/../private.mp3", "/audio/a?x.mp3", "/audio/%2e%2e/private.mp3", "/audio/a\\b.mp3", "/audio//a.mp3", "/audio/video.mp4"]) {
      await fs.writeFile(path.join(root, "content/music.json"), JSON.stringify({ ...music, tracks: [{ title: "bad", src }] }));
      await expect(inventory(root, storage)).rejects.toThrow(/路径|类型/);
    }
  });

  it("refuses a symlink escaping the public asset directory", async () => {
    const { root, storage } = await fixture();
    await fs.writeFile(path.join(root, "outside.mp3"), "secret");
    await fs.unlink(path.join(root, "public/audio/中文歌曲-123.mp3"));
    await fs.symlink(path.join(root, "outside.mp3"), path.join(root, "public/audio/中文歌曲-123.mp3"));
    await expect(inventory(root, storage)).rejects.toThrow("符号链接越界");
  });
});

describe("incremental OSS synchronization", () => {
  it("uses the real OSS SDK with V4 signatures and verifies uploads against an isolated server", async () => {
    const { root, storage } = await fixture();
    const assets = await inventory(root, storage);
    const objects = new Map();
    const problems = [];
    let puts = 0;
    const server = createServer(async (request, response) => {
      try {
        const key = decodeURIComponent(new URL(request.url, "http://localhost").pathname.slice(1));
        if (!request.headers.authorization?.startsWith("OSS4-HMAC-SHA256 ")) problems.push("Missing V4 signature");
        if (request.method === "PUT") {
          const chunks = [];
          for await (const chunk of request) chunks.push(chunk);
          const bytes = Buffer.concat(chunks);
          if (request.headers["content-md5"] !== createHash("md5").update(bytes).digest("base64")) problems.push("Payload checksum mismatch");
          if (request.headers["x-oss-forbid-overwrite"] !== "true") problems.push("Missing no-overwrite header");
          objects.set(key, { bytes, type: request.headers["content-type"], sha256: request.headers["x-oss-meta-sha256"] });
          puts++;
          response.end();
          return;
        }
        const object = objects.get(key);
        if (!object) { response.writeHead(404); response.end(); return; }
        response.writeHead(200, { "Content-Length": object.bytes.length, "Content-Type": object.type,
          ETag: `"${createHash("md5").update(object.bytes).digest("hex")}"`, "x-oss-meta-sha256": object.sha256 });
        response.end();
      } catch (error) { problems.push(error.message); response.writeHead(500); response.end(); }
    });
    let client;
    try {
      await new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
      client = new OSS({ endpoint: `http://127.0.0.1:${server.address().port}`, cname: true, secure: false,
        region: storage.region, bucket: storage.bucket, authorizationV4: true,
        accessKeyId: "test-only-access-key", accessKeySecret: "test-only-secret", timeout: 3000 });
      expect(await syncMissing(assets, client)).toEqual({ uploaded: 2, unchanged: 0 });
      expect(await syncMissing(assets, client)).toEqual({ uploaded: 0, unchanged: 2 });
      expect(puts).toBe(2);
      expect(problems).toEqual([]);
    } finally {
      client?.options?.agent?.destroy();
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it("uploads only missing objects with an atomic no-overwrite flag and payload checksum", async () => {
    const { root, storage } = await fixture();
    const assets = await inventory(root, storage);
    const objects = new Map([[assets[0].key, assets[0]]]);
    const client = { head: vi.fn(async (key) => { if (!objects.has(key)) throw absent(); return objectResult(objects.get(key)); }),
      put: vi.fn(async (key, file, options) => { expect(file).toBe(assets[1].file); expect(options.headers).toMatchObject({ "x-oss-forbid-overwrite": "true", "Content-MD5": assets[1].contentMd5 }); expect(options.meta.sha256).toBe(assets[1].sha256); objects.set(key, assets[1]); }) };
    expect(await syncMissing(assets, client)).toEqual({ uploaded: 1, unchanged: 1 });
    expect(client.put).toHaveBeenCalledTimes(1);
    expect(await syncMissing(assets, client)).toEqual({ uploaded: 0, unchanged: 2 });
    expect(client.put).toHaveBeenCalledTimes(1);
  });

  it("fails the whole preflight without uploading or overwriting when any key conflicts", async () => {
    const { root, storage } = await fixture();
    const assets = await inventory(root, storage);
    const client = { head: vi.fn().mockRejectedValueOnce(absent()).mockResolvedValueOnce({ res: { headers: { ...matched(assets[1]), etag: '"00000000000000000000000000000000"' } } }), put: vi.fn() };
    await expect(syncMissing(assets, client)).rejects.toThrow("同名资源内容冲突");
    expect(client.put).not.toHaveBeenCalled();
  });

  it("never treats missing bucket or access denial as permission to upload", async () => {
    const { root, storage } = await fixture();
    const assets = await inventory(root, storage);
    for (const error of [{ status: 404, code: "NoSuchBucket" }, { status: 403, code: "AccessDenied" }]) {
      const client = { head: vi.fn().mockRejectedValue(error), put: vi.fn() };
      await expect(syncMissing(assets, client)).rejects.toThrow("OSS 读取失败");
      expect(client.put).not.toHaveBeenCalled();
    }
    await expect(createOssClient(storage, {})).rejects.toThrow("缺少 OSS 上传凭据");
  });

  it("checks the object created by a concurrent uploader and detects post-upload corruption", async () => {
    const { root, storage } = await fixture();
    const [asset] = await inventory(root, storage);
    const client = { head: vi.fn().mockRejectedValueOnce(absent()).mockResolvedValueOnce(objectResult(asset)),
      put: vi.fn().mockRejectedValue({ code: "FileAlreadyExists" }) };
    await expect(syncMissing([asset], client)).resolves.toMatchObject({ uploaded: 1 });
    const corrupt = { head: vi.fn().mockRejectedValueOnce(absent()).mockResolvedValueOnce({ res: { headers: { ...matched(asset), "content-length": "9" } } }), put: vi.fn().mockResolvedValue({}) };
    await expect(syncMissing([asset], corrupt)).rejects.toThrow("上传后校验失败");
  });
});

describe("delivery verification and release gating", () => {
  it("parses the final response after proxy CONNECT headers", () => {
    expect(parseHeaders('HTTP/1.1 200 Connection established\r\n\r\nHTTP/2 206\r\nContent-Length: 1024\r\nContent-Range: bytes 0-1023/5000\r\n\r\n')).toEqual({ status: 206, headers: { "content-length": "1024", "content-range": "bytes 0-1023/5000" } });
  });

  it("checks actual content, MIME and exact Range on each edge using encoded Unicode URLs", async () => {
    const { root, storage } = await fixture();
    const [asset] = await inventory(root, storage);
    const request = vi.fn(async (url, end) => {
      expect(url).toContain("%E4%B8%AD%E6%96%87");
      return end === undefined ? { status: 200, headers: matched(asset) } : { status: 206, headers: { "content-length": String(end + 1), "content-range": `bytes 0-${end}/${asset.bytes}` } };
    });
    const results = await verifyDelivery([asset], storage.deliveryBases, { request });
    expect(results).toHaveLength(2);
    expect(results.every((x) => x.ok)).toBe(true);
    expect(request).toHaveBeenCalledTimes(4);
  });

  it("fails for missing, changed, incorrectly typed or non-seekable media", async () => {
    const { root, storage } = await fixture();
    const [asset] = await inventory(root, storage);
    for (const bad of [{ status: 404, headers: {} }, { status: 200, headers: { ...matched(asset), "content-length": "1" } },
      { status: 200, headers: { ...matched(asset), etag: '"00000000000000000000000000000000"' } },
      { status: 200, headers: { ...matched(asset), "content-type": "text/html" } }]) {
      await expect(checkDelivery(asset, storage.deliveryBases[0], async () => bad)).rejects.toThrow();
    }
    await expect(checkDelivery(asset, storage.deliveryBases[0], async (_url, end) => ({ status: 200, headers: end === undefined ? matched(asset) : {} }))).rejects.toThrow("分段读取无效");
    expect(compareObject(asset, { "content-length": String(asset.bytes), etag: 'W/"opaque"' })).toBe("缺少可核验的文件校验值");
  });

  it("retries stale edge responses and collects failures without losing the other edge result", async () => {
    const { root, storage } = await fixture();
    const [asset] = await inventory(root, storage);
    const results = await verifyDelivery([asset], storage.deliveryBases, { retries: 1, delay: async () => {}, request: async () => ({ status: 404, headers: {} }) });
    expect(results).toHaveLength(2);
    expect(results.every((x) => !x.ok && x.error === "HTTP 404")).toBe(true);
  });

  it("runs automatic upload and both-edge checks before pushing main", async () => {
    const script = await fs.readFile("scripts/deploy-remote.sh", "utf8");
    expect(script.indexOf("npm run media:release")).toBeGreaterThan(-1);
    expect(script.indexOf("npm run media:release")).toBeLessThan(script.indexOf('push origin main'));
    expect(script).not.toContain("--delete");
    const ignore = await fs.readFile(".gitignore", "utf8");
    expect(ignore).toContain(".env*");
    expect(await fs.readFile(".dockerignore", "utf8")).toContain(".env*");
  });
});
