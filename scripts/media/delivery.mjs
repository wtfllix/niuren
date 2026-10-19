import { execFile } from "node:child_process";
import { promisify } from "node:util";
const run = promisify(execFile);

export function parseHeaders(text) {
  const blocks = text.trim().split(/\r?\n\r?\n/).filter((block) => /^HTTP\/\S+\s+\d+/.test(block));
  const block = blocks.at(-1);
  if (!block) throw new Error("无法读取 HTTP 响应头。");
  const [first, ...lines] = block.split(/\r?\n/);
  return { status: Number(first.match(/^HTTP\/\S+\s+(\d+)/)[1]), headers: Object.fromEntries(lines.flatMap((line) => {
    const index = line.indexOf(":");
    return index < 0 ? [] : [[line.slice(0, index).toLowerCase(), line.slice(index + 1).trim()]];
  })) };
}

// Use curl so release checks use the same proxy and TLS setup as deployment.
export async function requestHeaders(url, rangeEnd) {
  const args = ["-sS", "--connect-timeout", "5", "--max-time", "20", "--dump-header", "-", "--output", process.platform === "win32" ? "NUL" : "/dev/null"];
  if (rangeEnd === undefined) args.push("--head");
  else args.push("--range", `0-${rangeEnd}`, "--max-filesize", String(rangeEnd + 1));
  args.push(url);
  try { return parseHeaders((await run("curl", args, { maxBuffer: 128 * 1024 })).stdout); }
  catch (error) {
    // A server ignoring Range may exceed the transfer cap; report its HTTP status.
    if (rangeEnd !== undefined && error.code === 63 && error.stdout) return parseHeaders(error.stdout);
    throw new Error(`媒体请求失败：${url}（curl ${error.code ?? "unknown"}）`);
  }
}

export function compareObject(asset, headers) {
  if (Number(headers["content-length"]) !== asset.bytes) return "文件大小不同";
  if (headers["x-oss-meta-sha256"]) return headers["x-oss-meta-sha256"] === asset.sha256 ? null : "SHA-256 不同";
  if (headers["content-md5"]) return headers["content-md5"] === asset.contentMd5 ? null : "MD5 不同";
  const etag = headers.etag?.replace(/^"|"$/g, "");
  if (/^[a-f\d]{32}$/i.test(etag ?? "")) return etag.toLowerCase() === asset.md5 ? null : "ETag / MD5 不同";
  return "缺少可核验的文件校验值";
}

export async function checkDelivery(asset, base, request = requestHeaders) {
  const url = new URL(asset.url, base).toString();
  const head = await request(url);
  if (head.status !== 200) throw new Error(`HTTP ${head.status}`);
  const mismatch = compareObject(asset, head.headers);
  if (mismatch) throw new Error(mismatch);
  const type = head.headers["content-type"]?.split(";")[0].trim().toLowerCase();
  if (!asset.acceptedTypes.includes(type)) throw new Error(`Content-Type 无效：${type ?? "缺失"}`);
  const end = Math.min(1023, asset.bytes - 1);
  const range = await request(url, end);
  if (range.status !== 206 || range.headers["content-range"] !== `bytes 0-${end}/${asset.bytes}`
    || Number(range.headers["content-length"]) !== end + 1) throw new Error(`分段读取无效：HTTP ${range.status}`);
  return { url, status: 200, rangeStatus: 206 };
}

export async function mapLimit(items, concurrency, work) {
  const results = new Array(items.length);
  let cursor = 0;
  await Promise.all(Array.from({ length: Math.min(items.length, concurrency) }, async () => {
    while (cursor < items.length) { const index = cursor++; results[index] = await work(items[index], index); }
  }));
  return results;
}

export async function verifyDelivery(files, bases, { request = requestHeaders, retries = 1, delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms)), onResult = () => {} } = {}) {
  return mapLimit(files.flatMap((asset) => bases.map((base) => ({ asset, base }))), 4, async ({ asset, base }) => {
    let failure;
    for (let attempt = 0; attempt <= retries; attempt++) {
      try { const result = { path: asset.url, base, ok: true, ...await checkDelivery(asset, base, request) }; onResult(result); return result; }
      catch (error) { failure = error.message; if (attempt < retries) await delay(1000); }
    }
    const result = { path: asset.url, base, ok: false, error: failure };
    onResult(result); return result;
  });
}
