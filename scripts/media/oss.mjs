import { compareObject } from "./delivery.mjs";

export async function createOssClient(storage, env = process.env) {
  if (!env.OSS_ACCESS_KEY_ID || !env.OSS_ACCESS_KEY_SECRET) {
    throw new Error("缺少 OSS 上传凭据。请按 .env.media.example 配置本机 .env.media.local；凭据不进入网站或镜像。只做人工上传校验可运行 npm run media:verify。");
  }
  const { default: OSS } = await import("ali-oss");
  return new OSS({ bucket: storage.bucket, region: storage.region, secure: true, authorizationV4: true,
    accessKeyId: env.OSS_ACCESS_KEY_ID, accessKeySecret: env.OSS_ACCESS_KEY_SECRET,
    ...(env.OSS_STS_TOKEN ? { stsToken: env.OSS_STS_TOKEN } : {}), timeout: 120_000 });
}

function headersOf(result) {
  return Object.fromEntries(Object.entries(result.res?.headers ?? {}).map(([key, value]) => [key.toLowerCase(), String(value)]));
}
async function head(client, asset) {
  try { return headersOf(await client.head(asset.key)); }
  catch (error) {
    if (error.status === 404 && error.code === "NoSuchKey") return null;
    // Never print SDK errors: they may contain signed URLs or credentials.
    throw new Error(`OSS 读取失败：${asset.url}（${error.code ?? error.status ?? "unknown"}）`);
  }
}

export async function syncMissing(files, client, onResult = () => {}) {
  // Inspect the whole batch first so a conflicting immutable key fails before any upload.
  const missing = [];
  for (const asset of files) {
    const headers = await head(client, asset);
    if (!headers) { missing.push(asset); continue; }
    const mismatch = compareObject(asset, headers);
    if (mismatch) throw new Error(`OSS 同名资源内容冲突：${asset.url}（${mismatch}）。不会覆盖；请使用新文件名并更新内容引用。`);
    onResult({ path: asset.url, action: "unchanged" });
  }
  for (const asset of missing) {
    try {
      await client.put(asset.key, asset.file, { mime: asset.contentType,
        headers: { "Content-Type": asset.contentType, "Content-MD5": asset.contentMd5,
          "Cache-Control": "public, max-age=31536000, immutable", "x-oss-forbid-overwrite": "true" },
        meta: { sha256: asset.sha256 } });
    } catch (error) {
      // A concurrent uploader may have created the same object. Still verify its bytes.
      if (error.code !== "FileAlreadyExists") throw new Error(`OSS 上传失败：${asset.url}（${error.code ?? error.status ?? "unknown"}）`);
    }
    const headers = await head(client, asset);
    if (!headers || compareObject(asset, headers)) throw new Error(`OSS 上传后校验失败：${asset.url}`);
    onResult({ path: asset.url, action: "uploaded" });
  }
  return { uploaded: missing.length, unchanged: files.length - missing.length };
}
