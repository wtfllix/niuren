// SPDX-License-Identifier: AGPL-3.0-or-later
// Stable /api/files URLs; local files remain available after an OSS migration.
const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');
const { processImage, imageMessages } = require('./image-processing.cjs');
const thumbnailKey = key => key.replace(/\.webp$/, '.thumb.webp');
const parentKey = key => /^images\/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.thumb\.webp$/.test(key) ? key.slice(0, -11) + '.webp' : null;

const types = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.gif': 'image/gif', '.webp': 'image/webp', '.mp4': 'video/mp4' };
const digest = data => createHash('sha256').update(data).digest('hex');
function validKey(key) {
  if (typeof key !== 'string' || !/^(images|videos)\/[a-zA-Z0-9][a-zA-Z0-9_.-]{0,179}$/.test(key)) return false;
  const mime = types[path.extname(key).toLowerCase()];
  return Boolean(mime && (key.startsWith('images/') ? mime.startsWith('image/') : mime.startsWith('video/')));
}
function sniff(buffer) {
  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) return ['image/png', '.png'];
  if (buffer.length >= 3 && buffer.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex'))) return ['image/jpeg', '.jpg'];
  if (['GIF87a', 'GIF89a'].includes(buffer.subarray(0, 6).toString())) return ['image/gif', '.gif'];
  if (buffer.subarray(0, 4).toString() === 'RIFF' && buffer.subarray(8, 12).toString() === 'WEBP') return ['image/webp', '.webp'];
  if (buffer.length >= 12 && buffer.subarray(4, 8).toString() === 'ftyp') return ['video/mp4', '.mp4'];
  throw new Error('仅支持 JPEG、PNG、GIF、WebP 图片及 MP4 视频。');
}
function origin(value) {
  if (!value) return '';
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || url.pathname !== '/') throw new Error('媒体域名必须是 HTTPS origin。');
  return url.origin;
}

function createMediaStore({ pool, env = process.env, directory, ossFactory } = {}) {
  if (!pool) throw new Error('Media database required');
  const root = path.resolve(directory || env.COMMUNITY_MEDIA_DIR || '/app/uploads');
  const publicOrigin = origin(env.COMMUNITY_MEDIA_PUBLIC_ORIGIN);
  const writeStorage = env.COMMUNITY_MEDIA_WRITE_STORAGE || 'local';
  if (!['local', 'oss'].includes(writeStorage)) throw new Error('Invalid media write storage');
  const maxImage = Number(env.COMMUNITY_IMAGE_MAX_BYTES || 10 * 1024 * 1024);
  const maxVideo = Number(env.COMMUNITY_VIDEO_MAX_BYTES || 30 * 1024 * 1024);
  const reserve = Number(env.COMMUNITY_MEDIA_RESERVE_BYTES || 512 * 1024 * 1024);
  if (![maxImage, maxVideo, reserve].every(n => Number.isSafeInteger(n) && n >= 0) || !maxImage || !maxVideo) throw new Error('Invalid media limits');
  const localPath = key => {
    if (!validKey(key)) throw new Error('Invalid media key');
    return path.join(root, key);
  };
  async function find(key) {
    if (!validKey(key)) return null;
    const [rows] = await pool.execute('SELECT * FROM niuren_media WHERE media_key=?', [key]);
    return rows[0] || null;
  }
  async function checkedFile(key) {
    const file = localPath(key);
    const info = await fs.lstat(file);
    if (!info.isFile() || info.isSymbolicLink() || await fs.realpath(file) !== file) throw new Error('Invalid local media file');
    return { file, info };
  }
  async function registerAll(assets, actor) {
    const write = async db => {
      for (const { key, buffer, mime } of assets) {
        await db.execute('INSERT INTO niuren_media (media_key, byte_size, sha256, content_type) VALUES (?, ?, ?, ?)', [key, buffer.length, digest(buffer), mime]);
        if (actor) {
          if (!['user','admin'].includes(actor.kind) || !/^[1-9]\d{0,18}$/.test(String(actor.id))) throw new Error('Invalid media owner');
          await db.execute('INSERT INTO niuren_media_owners (media_key,actor_kind,actor_id) VALUES (?,?,?)', [key,actor.kind,String(actor.id)]);
        }
      }
    };
    if (actor) await require('./publication.cjs').transaction(pool, write);
    else await write(pool); // Explicit inventory of historical files has no inferred owner.
  }
  async function register(key, buffer, mime, actor) {
    return registerAll([{key,buffer,mime}], actor);
  }
  async function upload(buffer, filename, claimedMime, actor, purpose = 'post') {
    let key;
    try {
      if (!Buffer.isBuffer(buffer) || !buffer.length) throw new Error('文件为空。');
      let [mime, extension] = sniff(buffer);
      if (mime !== claimedMime && !(mime === 'image/jpeg' && claimedMime === 'image/jpg')) throw new Error('文件内容与声明类型不一致。');
      const kind = mime.startsWith('image/') ? 'images' : 'videos';
      if (buffer.length > (kind === 'images' ? maxImage : maxVideo)) throw new Error('文件超过上传大小限制。');
      let thumbnail = null;
      if (kind === 'images') {
        const processed = await processImage(buffer, purpose);
        buffer = processed.data; mime = processed.mime; extension = processed.extension; thumbnail = processed.thumbnail;
        if (buffer.length > maxImage) throw new Error('文件超过上传大小限制。');
      } else if (purpose !== 'post') throw new Error('图片用途无效。');
      await fs.mkdir(path.join(root, kind), { recursive: true });
      const disk = await fs.statfs(root);
      if (disk.bavail * disk.bsize - buffer.length - (thumbnail?.length || 0) < reserve) throw new Error('存储空间不足，请稍后再试。');
      key = `${kind}/${randomUUID()}${extension}`;
      const assets = [{key,buffer,mime}];
      if (thumbnail) assets.push({key:thumbnailKey(key),buffer:thumbnail,mime:'image/webp'});
      for (const asset of assets) {
        const handle = await fs.open(localPath(asset.key), 'wx', 0o640);
        try { await handle.writeFile(asset.buffer); await handle.sync(); } finally { await handle.close(); }
      }
      await registerAll(assets, actor);
      if (writeStorage === 'oss') {
        for (const asset of assets) { await copyToOss(asset.key); await activateOss(asset.key); }
      }
      return { success: true, url: `${publicOrigin}/api/files/${key}`, mediaKey: key, size:buffer.length,
        ...(thumbnail ? {thumbnailUrl:`${publicOrigin}/api/files/${key}?variant=thumbnail`} : {}) };
    } catch (error) {
      // A failed database write leaves an unreferenced file for explicit inventory/recovery.
      // Never delete historical files or expose filesystem/cloud credentials in responses.
      const safe = ['文件为空。', '仅支持 JPEG、PNG、GIF、WebP 图片及 MP4 视频。', '文件内容与声明类型不一致。', '文件超过上传大小限制。', '存储空间不足，请稍后再试。'];
      return { success: false, message: [...safe,...imageMessages].includes(error.message) ? error.message : '媒体保存失败，请稍后重试。' };
    }
  }
  function ossSettings() {
    const bucket = env.COMMUNITY_MEDIA_OSS_BUCKET;
    const region = env.COMMUNITY_MEDIA_OSS_REGION;
    const prefix = (env.COMMUNITY_MEDIA_OSS_PREFIX || 'community').replace(/^\/+|\/+$/g, '');
    if (!bucket || !region || !/^[a-zA-Z0-9/_-]+$/.test(prefix) || prefix.split('/').some(p => !p)) throw new Error('Community OSS configuration required');
    return { bucket, region, prefix };
  }
  function client() {
    const settings = ossSettings();
    if (ossFactory) return ossFactory(settings);
    if (!env.COMMUNITY_MEDIA_OSS_ACCESS_KEY_ID || !env.COMMUNITY_MEDIA_OSS_ACCESS_KEY_SECRET) throw new Error('Community OSS credentials required');
    const OSS = require('ali-oss');
    return new OSS({ bucket: settings.bucket, region: settings.region, secure: true, authorizationV4: true,
      accessKeyId: env.COMMUNITY_MEDIA_OSS_ACCESS_KEY_ID, accessKeySecret: env.COMMUNITY_MEDIA_OSS_ACCESS_KEY_SECRET,
      ...(env.COMMUNITY_MEDIA_OSS_STS_TOKEN ? { stsToken: env.COMMUNITY_MEDIA_OSS_STS_TOKEN } : {}), timeout: 120000 });
  }
  function expectedObject(row) {
    const settings = ossSettings();
    const object = `${settings.prefix}/${row.media_key}`;
    if (row.oss_key && (row.oss_key !== object || row.oss_bucket !== settings.bucket || row.oss_region !== settings.region)) throw new Error('OSS location differs from recorded copy');
    return { ...settings, object };
  }
  async function verifyRemote(oss, object, row) {
    const result = await oss.getStream(object);
    const hash = createHash('sha256');
    let bytes = 0;
    try {
      for await (const chunk of result.stream) {
        bytes += chunk.length;
        if (bytes > Number(row.byte_size)) throw new Error('OSS byte count mismatch');
        hash.update(chunk);
      }
      if (bytes !== Number(row.byte_size) || hash.digest('hex') !== row.sha256) throw new Error('OSS content mismatch');
    } finally { result.stream.destroy(); }
  }
  async function localBytes(row) {
    const { file } = await checkedFile(row.media_key);
    const data = await fs.readFile(file);
    if (data.length !== Number(row.byte_size) || digest(data) !== row.sha256) throw new Error('Local media content mismatch');
    return data;
  }
  async function copyToOss(key) {
    const row = await find(key);
    if (!row || row.retired_at) throw new Error('Media not available for migration');
    const data = await localBytes(row);
    const target = expectedObject(row);
    const oss = client();
    try {
      await oss.put(target.object, data, { mime: row.content_type,
        headers: { 'Content-Type': row.content_type, 'x-oss-forbid-overwrite': 'true' }, meta: { sha256: row.sha256 } });
    } catch (error) { if (error.code !== 'FileAlreadyExists') throw new Error('OSS copy failed'); }
    await verifyRemote(oss, target.object, row);
    await pool.execute('UPDATE niuren_media SET oss_bucket=?, oss_region=?, oss_key=?, oss_verified_at=NOW() WHERE media_key=? AND sha256=?', [target.bucket, target.region, target.object, key, row.sha256]);
    return { key, copied: true, storage: row.storage_provider };
  }
  async function activateOss(key) {
    const row = await find(key);
    if (row?.retired_at || !row?.oss_verified_at || !row.oss_key) throw new Error('Copy and verify an active file before switching');
    const target = expectedObject(row);
    await verifyRemote(client(), target.object, row);
    await pool.execute("UPDATE niuren_media SET storage_provider='oss', oss_verified_at=NOW() WHERE media_key=? AND sha256=?", [key, row.sha256]);
    return { key, storage: 'oss' };
  }
  async function rollbackLocal(key) {
    const row = await find(key);
    if (!row) throw new Error('Media not cataloged');
    await localBytes(row);
    await pool.execute("UPDATE niuren_media SET storage_provider='local' WHERE media_key=? AND sha256=?", [key, row.sha256]);
    return { key, storage: 'local' };
  }
  async function indexLocal() {
    const result = { indexed: 0, existing: 0 };
    for (const kind of ['images', 'videos']) {
      const folder = path.join(root, kind);
      await fs.mkdir(folder, { recursive: true });
      for (const name of await fs.readdir(folder)) {
        const key = `${kind}/${name}`;
        if (!validKey(key)) throw new Error('Unsupported local file; inventory manually before migration');
        const { file } = await checkedFile(key);
        const data = await fs.readFile(file);
        const row = await find(key);
        if (row) { if (Number(row.byte_size) !== data.length || row.sha256 !== digest(data)) throw new Error('Catalog/local file mismatch'); result.existing++; }
        else {
          const [mime] = sniff(data);
          if (types[path.extname(key).toLowerCase()] !== mime) throw new Error('Local file format mismatch');
          await register(key, data, mime); result.indexed++;
        }
      }
    }
    return result;
  }
  async function inventory() {
    const [rows] = await pool.execute('SELECT * FROM niuren_media ORDER BY media_key', []);
    const disk = await fs.statfs(root);
    return { files: rows, count: rows.length, bytes: rows.reduce((n, r) => n + Number(r.byte_size), 0), freeBytes: disk.bavail * disk.bsize, reserveBytes: reserve };
  }
  function pathFromUrl(value) {
    try {
      if (typeof value !== 'string') return null;
      let pathname = value;
      if (!value.startsWith('/api/files/')) {
        const url = new URL(value);
        if (url.username || url.password || ![publicOrigin, env.COMMUNITY_URL].filter(Boolean).includes(url.origin)) return null;
        pathname = url.pathname;
      }
      const key = pathname.slice('/api/files/'.length);
      return pathname.startsWith('/api/files/') && validKey(key) ? localPath(key) : null;
    } catch { return null; }
  }
  async function retire(file) {
    if (typeof file !== 'string') return false;
    const key = path.relative(root, path.resolve(file)).split(path.sep).join('/');
    if (!validKey(key) || !await find(key)) return false;
    // Hide deleted content, but retain both local and remote copies for explicit retention/rollback.
    await pool.execute('UPDATE niuren_media SET retired_at=COALESCE(retired_at,NOW()) WHERE media_key=?', [key]);
    return true;
  }
  async function verifyLocal() {
    const report = await inventory();
    for (const row of report.files) await localBytes(row);
    return { verified: report.count, bytes: report.bytes, freeBytes: report.freeBytes };
  }
  async function serve(req, res) {
    try {
      let key = `${req.params.kind}/${req.params.filename}`;
      if (!validKey(key)) return res.status(400).end();
      let row = await find(key);
      if (!row || row.retired_at) return res.status(404).end();
      const parent = parentKey(key);
      if (parent) {
        const original = await find(parent);
        if (!original || original.retired_at) return res.status(404).end();
      } else if (req.query?.variant === 'thumbnail' && key.startsWith('images/') && key.endsWith('.webp')) {
        const small = await find(thumbnailKey(key));
        // Old images and avatars have no derivative: serve their existing file unchanged.
        if (small && !small.retired_at) { row = small; key = small.media_key; }
      }
      res.set({ 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' });
      if (row.storage_provider === 'oss') {
        const { object } = expectedObject(row);
        // A private bucket remains private. No permanent public URL or credentials in posts.
        const url = await client().signatureUrlV4(req.method === 'HEAD' ? 'HEAD' : 'GET', 300, {}, object);
        res.set('Cache-Control', 'no-store');
        return res.redirect(307, url);
      }
      const { file, info } = await checkedFile(key);
      if (info.size !== Number(row.byte_size)) return res.status(503).end();
      // Express sendFile implements HEAD, conditional requests and byte ranges for video seeking.
      return res.sendFile(file, { dotfiles: 'deny', acceptRanges: true, maxAge: '5m', headers: { 'Content-Type': row.content_type } }, error => {
        if (error && !res.headersSent) res.status(error.statusCode || 500).end();
      });
    } catch (error) {
      if (!res.headersSent) res.status(error.code === 'ENOENT' ? 404 : 503).end();
    }
  }
  return { upload, find, localPath, copyToOss, activateOss, rollbackLocal, indexLocal, inventory, verifyLocal, pathFromUrl, retire, serve };
}

let singleton;
function store() { return singleton ||= createMediaStore({ pool: require('./config/config').pool }); }
function installUploads() {
  const uploads = require('./utils/uploadHelper');
  for (const name of ['uploadFile', 'uploadImage', 'uploadVideo', 'saveImageToLocal', 'saveVideoToLocal']) uploads[name] = (...args) => store().upload(...args);
}
function mount(app) { app.get('/api/files/:kind/:filename', (req, res) => store().serve(req, res)); }
module.exports = { createMediaStore, validKey, sniff, installUploads, mount, store };
