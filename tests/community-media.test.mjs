import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { createMediaStore, validKey } = require('../deploy/community/media.cjs');

const sharp = require('sharp');
const { processImage } = require('../deploy/community/image-processing.cjs');
let png, normalized;
beforeAll(async () => {
  png = await sharp({create:{width:64,height:48,channels:4,background:{r:35,g:90,b:140,alpha:0.5}}}).png().toBuffer();
  normalized = (await processImage(png, 'avatar')).data;
});
const mp4 = Buffer.concat([Buffer.from('000000186674797069736f6d', 'hex'), Buffer.alloc(64)]);
let directory;
beforeEach(async () => { directory = await fs.mkdtemp(path.join(os.tmpdir(), 'niuren-community-media-')); });
afterEach(async () => { await fs.rm(directory, { recursive: true, force: true }); });

function setup(overrides = {}) {
  const rows = new Map();
  const objects = new Map();
  const owners = new Map();
  const execute = vi.fn(async (sql, args) => {
    if (sql.startsWith('SELECT *') && sql.includes('WHERE')) return [[rows.get(args[0])].filter(Boolean)];
    if (sql.startsWith('SELECT *')) return [[...rows.values()]];
    if (sql.startsWith('INSERT INTO niuren_media_owners')) { owners.set(args[0], {kind:args[1],id:args[2]}); }
    else if (sql.startsWith('INSERT')) {
      if (rows.has(args[0])) throw new Error('Duplicate key');
      rows.set(args[0], { media_key: args[0], byte_size: args[1], sha256: args[2], content_type: args[3], storage_provider: 'local' });
    } else if (sql.includes('SET oss_bucket')) {
      Object.assign(rows.get(args[3]), { oss_bucket: args[0], oss_region: args[1], oss_key: args[2], oss_verified_at: new Date() });
    } else if (sql.includes("storage_provider='oss'")) rows.get(args[0]).storage_provider = 'oss';
    else if (sql.includes("storage_provider='local'")) rows.get(args[0]).storage_provider = 'local';
    else if (sql.includes('SET retired_at')) rows.get(args[0]).retired_at = new Date();
    return [{ affectedRows: 1 }];
  });
  const cloud = {
    put: vi.fn(async (key, data) => {
      if (objects.has(key)) { const e = new Error('exists'); e.code = 'FileAlreadyExists'; throw e; }
      objects.set(key, Buffer.from(data));
    }),
    getStream: vi.fn(async key => ({ stream: Readable.from([objects.get(key) || Buffer.alloc(0)]) })),
    signatureUrlV4: vi.fn(async method => `https://private-oss.example/file?method=${method}&signature=temporary`)
  };
  const env = { COMMUNITY_MEDIA_RESERVE_BYTES: '0', COMMUNITY_MEDIA_OSS_BUCKET: 'community-only', COMMUNITY_MEDIA_OSS_REGION: 'oss-cn-hongkong', COMMUNITY_URL: 'https://community.niu123.net', ...overrides };
  let savedRows, savedOwners;
  const connection={execute,beginTransaction:async()=>{savedRows=new Map(rows);savedOwners=new Map(owners);},commit:vi.fn(async()=>{}),rollback:vi.fn(async()=>{rows.clear();owners.clear();for(const [key,value] of savedRows)rows.set(key,value);for(const [key,value] of savedOwners)owners.set(key,value);}),release:vi.fn()};
  const media = createMediaStore({ pool: { execute, getConnection:async()=>connection }, env, directory, ossFactory: () => cloud });
  return { media, rows, objects, execute, cloud, env, owners, connection };
}
function response() {
  const res = { headersSent: false };
  for (const name of ['status', 'end', 'set', 'sendFile', 'redirect']) res[name] = vi.fn(() => res);
  return res;
}
const upload = s => s.media.upload(png, 'original-filename.png', 'image/png', undefined, 'avatar');
const req = key => ({ params: { kind: key.split('/')[0], filename: key.split('/')[1] }, method: 'GET' });

describe('community local media and migration', () => {
  it('writes local media with a stable URL, hash and storage metadata', async () => {
    const s = setup(); const result = await upload(s);
    expect(result.success).toBe(true);
    expect(result.url).toBe(`/api/files/${result.mediaKey}`);
    expect(result).not.toHaveProperty('filePath');
    expect(await fs.readFile(s.media.localPath(result.mediaKey))).toEqual(normalized);
    expect(s.rows.get(result.mediaKey)).toMatchObject({ storage_provider: 'local', content_type: 'image/webp', byte_size: normalized.length });
    expect(s.rows.get(result.mediaKey).sha256).toMatch(/^[a-f0-9]{64}$/);
    expect(s.cloud.put).not.toHaveBeenCalled();
  });
  it('supports an optional fixed media origin without changing the resource key', async () => {
    const s = setup({ COMMUNITY_MEDIA_PUBLIC_ORIGIN: 'https://media.niu123.net' });
    const result = await upload(s);
    expect(result.url).toBe(`https://media.niu123.net/api/files/${result.mediaKey}`);
    expect(s.media.pathFromUrl(result.url)).toBe(s.media.localPath(result.mediaKey));
    expect(s.media.pathFromUrl(`https://evil.example/api/files/${result.mediaKey}`)).toBeNull();
  });
  it('supports an explicit OSS write policy for future uploads while retaining a local copy', async () => {
    const s = setup({ COMMUNITY_MEDIA_WRITE_STORAGE: 'oss' }); const result = await upload(s);
    expect(result.success).toBe(true);
    expect(result.url).toBe(`/api/files/${result.mediaKey}`);
    expect(s.rows.get(result.mediaKey).storage_provider).toBe('oss');
    expect(await fs.readFile(s.media.localPath(result.mediaKey))).toEqual(normalized);
  });
  it('does not silently fall back when the configured OSS upload fails', async () => {
    const s = setup({ COMMUNITY_MEDIA_WRITE_STORAGE: 'oss' }); s.cloud.put.mockRejectedValue(new Error('cloud unavailable'));
    expect((await upload(s)).success).toBe(false);
    expect([...s.rows.values()][0].storage_provider).toBe('local');
    expect(await s.media.verifyLocal()).toMatchObject({ verified: 1 });
  });
  it.each(['../outside.png', 'images/../outside.png', 'images/a.svg', 'videos/a.png', 'images/a.png?x=1', 'images/a%2f..png', 'images/..'])('rejects unsafe key %s', key => { expect(validKey(key)).toBe(false); });
  it('checks file signatures, declared type, limits and free disk space', async () => {
    const s = setup({ COMMUNITY_IMAGE_MAX_BYTES: '16' });
    expect((await upload(s)).success).toBe(false);
    expect((await s.media.upload(Buffer.from('<svg/>'), 'fake.png', 'image/png')).success).toBe(false);
    expect((await s.media.upload(mp4, 'fake.png', 'image/png')).success).toBe(false);
    const full = setup({ COMMUNITY_MEDIA_RESERVE_BYTES: String(Number.MAX_SAFE_INTEGER) });
    expect((await upload(full)).message).toBe('存储空间不足，请稍后再试。');
    expect(full.rows.size).toBe(0);
  });
  it('serves local files through sendFile with byte-range support', async () => {
    const s = setup(); const result = await s.media.upload(mp4, 'video.mp4', 'video/mp4'); const res = response();
    await s.media.serve(req(result.mediaKey), res);
    expect(res.sendFile).toHaveBeenCalledWith(s.media.localPath(result.mediaKey), expect.objectContaining({ acceptRanges: true, headers: { 'Content-Type': 'video/mp4' } }), expect.any(Function));
  });
  it('copies and verifies without switching traffic or deleting local files', async () => {
    const s = setup(); const result = await upload(s);
    await s.media.copyToOss(result.mediaKey);
    const row = s.rows.get(result.mediaKey);
    expect(row.storage_provider).toBe('local'); expect(row.oss_verified_at).toBeTruthy();
    expect(s.cloud.put.mock.calls[0][2].headers['x-oss-forbid-overwrite']).toBe('true');
    expect(await fs.readFile(s.media.localPath(result.mediaKey))).toEqual(normalized);
    expect(row.oss_key).toBe(`community/${result.mediaKey}`);
  });
  it('refuses to switch until copy has been independently verified', async () => {
    const s = setup(); const result = await upload(s);
    await expect(s.media.activateOss(result.mediaKey)).rejects.toThrow('verify');
    await s.media.copyToOss(result.mediaKey);
    s.objects.set(`community/${result.mediaKey}`, Buffer.alloc(png.length));
    await expect(s.media.activateOss(result.mediaKey)).rejects.toThrow('mismatch');
    expect(s.rows.get(result.mediaKey).storage_provider).toBe('local');
  });
  it('does not overwrite conflicting OSS objects or mark them as verified', async () => {
    const s = setup(); const result = await upload(s);
    s.objects.set(`community/${result.mediaKey}`, Buffer.from('conflicting data'));
    await expect(s.media.copyToOss(result.mediaKey)).rejects.toThrow('mismatch');
    expect(s.rows.get(result.mediaKey).oss_verified_at).toBeUndefined();
    expect(s.objects.get(`community/${result.mediaKey}`).toString()).toBe('conflicting data');
  });
  it('resumes an identical existing copy and switches while preserving the public URL', async () => {
    const s = setup(); const result = await upload(s);
    await s.media.copyToOss(result.mediaKey); await s.media.copyToOss(result.mediaKey);
    await s.media.activateOss(result.mediaKey);
    const res = response(); await s.media.serve(req(result.mediaKey), res);
    expect(res.redirect).toHaveBeenCalledWith(307, expect.stringContaining('signature=temporary'));
    expect(res.set).toHaveBeenCalledWith('Cache-Control', 'no-store');
    expect(result.url).toBe(`/api/files/${result.mediaKey}`);
    const head = response(); await s.media.serve({ ...req(result.mediaKey), method: 'HEAD' }, head);
    expect(s.cloud.signatureUrlV4).toHaveBeenLastCalledWith('HEAD', 300, {}, `community/${result.mediaKey}`);
  });
  it('rolls back only after checking the retained local file', async () => {
    const s = setup(); const result = await upload(s);
    await s.media.copyToOss(result.mediaKey); await s.media.activateOss(result.mediaKey);
    await fs.writeFile(s.media.localPath(result.mediaKey), Buffer.alloc(png.length));
    await expect(s.media.rollbackLocal(result.mediaKey)).rejects.toThrow('mismatch');
    expect(s.rows.get(result.mediaKey).storage_provider).toBe('oss');
    await fs.writeFile(s.media.localPath(result.mediaKey), normalized);
    await s.media.rollbackLocal(result.mediaKey);
    expect(s.rows.get(result.mediaKey).storage_provider).toBe('local');
  });
  it('indexes historical local uploads without changing their URLs', async () => {
    const s = setup(); await fs.mkdir(path.join(directory, 'images'));
    await fs.writeFile(path.join(directory, 'images/old-file.png'), png);
    expect(await s.media.indexLocal()).toEqual({ indexed: 1, existing: 0 });
    expect(await s.media.indexLocal()).toEqual({ indexed: 0, existing: 1 });
    expect(s.rows.has('images/old-file.png')).toBe(true);
    expect(await s.media.verifyLocal()).toMatchObject({ verified: 1, bytes: png.length });
  });
  it('rejects symlinks and detects corruption during inventory verification', async () => {
    const s = setup(); await fs.mkdir(path.join(directory, 'images'));
    await fs.symlink('/etc/passwd', path.join(directory, 'images/link.png'));
    await expect(s.media.indexLocal()).rejects.toThrow('Invalid local');
  });
  it('hides deleted media while retaining files and does not reopen it on rollback', async () => {
    const s = setup(); const result = await upload(s);
    expect(await s.media.retire(s.media.localPath(result.mediaKey))).toBe(true);
    const res = response(); await s.media.serve(req(result.mediaKey), res);
    expect(res.status).toHaveBeenCalledWith(404);
    expect(await fs.readFile(s.media.localPath(result.mediaKey))).toEqual(normalized);
    await s.media.rollbackLocal(result.mediaKey);
    expect(s.rows.get(result.mediaKey).retired_at).toBeTruthy();
    await expect(s.media.copyToOss(result.mediaKey)).rejects.toThrow('not available');
  });
  it('fails closed when configured OSS location differs from the recorded copy', async () => {
    const s = setup(); const result = await upload(s); await s.media.copyToOss(result.mediaKey);
    s.env.COMMUNITY_MEDIA_OSS_BUCKET = 'wrong-bucket';
    await expect(s.media.activateOss(result.mediaKey)).rejects.toThrow('differs');
  });
  it('leaves failed uploads unreferenced and recoverable when metadata registration fails', async () => {
    const s = setup(); s.execute.mockRejectedValueOnce(new Error('database unavailable with secret'));
    const result = await upload(s); expect(result).toEqual({ success: false, message: '媒体保存失败，请稍后重试。' });
    expect(s.rows.size).toBe(0);
    expect(await s.media.indexLocal()).toEqual({ indexed: 1, existing: 0 });
  });
  it('stores normalized post images and thumbnails with independent inventory hashes',async()=>{
    const s=setup(),result=await s.media.upload(png,'post.png','image/png');
    expect(result.success).toBe(true);expect(s.rows.size).toBe(2);
    const small=result.mediaKey.replace('.webp','.thumb.webp');
    expect(await sharp(await fs.readFile(s.media.localPath(result.mediaKey))).metadata()).toMatchObject({format:'webp',width:64,height:48,hasAlpha:true});
    expect(result.thumbnailUrl).toBe(result.url+'?variant=thumbnail');
    expect(s.rows.get(small).content_type).toBe('image/webp');
    expect(result.size).toBe(s.rows.get(result.mediaKey).byte_size);
    const res=response();await s.media.serve({...req(result.mediaKey),query:{variant:'thumbnail'}},res);
    expect(res.sendFile).toHaveBeenCalledWith(s.media.localPath(small),expect.any(Object),expect.any(Function));
    expect(await s.media.verifyLocal()).toMatchObject({verified:2});
  });
  it('keeps thumbnail delivery tied to the parent publication status',async()=>{
    const s=setup(),result=await s.media.upload(png,'post.png','image/png'),small=result.mediaKey.replace('.webp','.thumb.webp');
    // Simulate retirement by publication/moderation, which also writes retired_at directly.
    s.rows.get(result.mediaKey).retired_at=new Date();
    for(const request of [{...req(result.mediaKey),query:{variant:'thumbnail'}},req(small)]){
      const res=response();await s.media.serve(request,res);expect(res.status).toHaveBeenCalledWith(404);expect(res.sendFile).not.toHaveBeenCalled();
    }
    expect(await fs.readFile(s.media.localPath(small))).toBeInstanceOf(Buffer);
  });
  it('falls back to original delivery for historical files and avatars without thumbnails',async()=>{
    const s=setup();await fs.mkdir(path.join(directory,'images'));await fs.writeFile(path.join(directory,'images/old.png'),png);await s.media.indexLocal();
    const avatar=await upload(s);
    for(const key of ['images/old.png',avatar.mediaKey]){
      const res=response();await s.media.serve({...req(key),query:{variant:'thumbnail'}},res);
      expect(res.sendFile).toHaveBeenCalledWith(s.media.localPath(key),expect.any(Object),expect.any(Function));
    }
    expect(await fs.readFile(s.media.localPath('images/old.png'))).toEqual(png);
  });
  it('copies both derivatives to OSS and signs the thumbnail object for HEAD',async()=>{
    const s=setup({COMMUNITY_MEDIA_WRITE_STORAGE:'oss'}),result=await s.media.upload(png,'post.png','image/png');
    expect(result.success).toBe(true);expect(s.cloud.put).toHaveBeenCalledTimes(2);
    const small=result.mediaKey.replace('.webp','.thumb.webp');
    const res=response();await s.media.serve({...req(result.mediaKey),method:'HEAD',query:{variant:'thumbnail'}},res);
    expect(s.cloud.signatureUrlV4).toHaveBeenLastCalledWith('HEAD',300,{},'community/'+small);
  });
  it('registers both derivatives and owners in one transaction and rolls back partial writes',async()=>{
    const s=setup(),actor={kind:'user',id:'7'};
    const result=await s.media.upload(png,'post.png','image/png',actor);
    expect(result.success).toBe(true);expect(s.owners.size).toBe(2);expect(s.connection.commit).toHaveBeenCalledTimes(1);
    const other=setup(),execute=other.execute.getMockImplementation();
    other.execute.mockImplementation(async(sql,args)=>{
      if(sql.startsWith('INSERT INTO niuren_media_owners')&&args[0].endsWith('.thumb.webp'))throw Error('fixture database failure');
      return execute(sql,args);
    });
    expect((await other.media.upload(png,'post.png','image/png',actor)).success).toBe(false);
    expect(other.rows.size).toBe(0);expect(other.owners.size).toBe(0);expect(other.connection.rollback).toHaveBeenCalledTimes(1);
  });
  it('rejects a forged PNG header rather than persisting an undecodable image',async()=>{
    const s=setup(),fake=Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),Buffer.alloc(64)]);
    const result=await s.media.upload(fake,'fake.png','image/png');
    expect(result.success).toBe(false);expect(result.message).toContain('无法解码');expect(s.rows.size).toBe(0);
  });

});
