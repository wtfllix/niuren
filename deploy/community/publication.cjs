// SPDX-License-Identifier: AGPL-3.0-or-later
const { randomUUID, createHash } = require('node:crypto');
const STATUS = Object.freeze({ PUBLISHED: 0, DRAFT: 1, PENDING: 2, REJECTED: 3 });
const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
function canonicalJSON(value) {
  const sorted = item => Array.isArray(item) ? item.map(sorted) : item && typeof item === 'object' ? Object.fromEntries(Object.keys(item).sort().map(key => [key,sorted(item[key])])) : item;
  return JSON.stringify(sorted(value));
}
function fail(code, message) { const e = new Error(message); e.code = code; throw e; }
function identifier(value) {
  if (!/^[1-9]\d{0,18}$/.test(String(value))) fail(400, '无效的标识');
  return String(value);
}
function actorFromRequest(req, kind) {
  if (kind === 'admin' && req.user?.type === 'admin' && req.user.adminId) return { kind, id: identifier(req.user.adminId) };
  if (kind === 'user' && req.user && !req.user.type && !req.user.adminId) return { kind, id: identifier(req.user.id) };
  fail(403, '执行身份无效');
}
async function transaction(pool, fn) {
  const db = await pool.getConnection();
  try { await db.beginTransaction(); const result = await fn(db); await db.commit(); return result; }
  catch (error) { try { await db.rollback(); } catch { /* Preserve original error. */ } throw error; }
  finally { db.release(); }
}
async function event(db, postId, actor, action, detail = null) {
  const [[version]] = await db.execute('SELECT revision FROM niuren_post_versions WHERE post_id=? ORDER BY id DESC LIMIT 1', [postId]);
  await db.execute('INSERT INTO niuren_post_events (post_id,revision,actor_kind,actor_id,action,detail) VALUES (?,?,?,?,?,?)',
    [postId, version?.revision || null, actor.kind, String(actor.id), action, JSON.stringify(detail)]);
}
function mediaKey(value, kind, env) {
  if (typeof value !== 'string' || value.length > 500) fail(400, '无效的媒体地址');
  let url;
  try { url = new URL(value, env.COMMUNITY_URL || 'https://community.invalid'); } catch { fail(400, '无效的媒体地址'); }
  const origins = [env.COMMUNITY_URL || 'https://community.invalid', env.COMMUNITY_MEDIA_PUBLIC_ORIGIN].filter(Boolean).map(v => new URL(v).origin);
  if (url.protocol !== 'https:' || !origins.includes(url.origin) || url.username || url.password || url.search || url.hash
    || !new RegExp('^/api/files/' + kind + '/[a-zA-Z0-9][a-zA-Z0-9_.-]{0,179}$').test(url.pathname)) fail(400, '无效的媒体地址');
  return url.pathname.slice('/api/files/'.length);
}
function createPublication({ pool, moderation, sanitizeContent, env = process.env, botAuthority }) {
  async function authorize(db, actor) {
    if (actor?.kind === 'bot_service' && botAuthority) return botAuthority.authorize(db, actor);
    // Ordinary request identities retain their V1-A rules.
    if (!actor || !['user', 'admin'].includes(actor.kind)) fail(403, '执行身份无效');
    identifier(actor.id);
    const sql = actor.kind === 'admin' ? 'SELECT id FROM admin WHERE id=? FOR UPDATE' : 'SELECT id FROM users WHERE id=? AND is_active=1 FOR UPDATE';
    const [[row]] = await db.execute(sql, [actor.id]);
    if (!row) fail(403, '账号不可用');
  }
  async function registered(db, url, kind, actor, previous) {
    // Existing references are retained, never newly claimed. Includes legacy external media.
    if (previous.includes(url)) return;
    const key = mediaKey(url, kind, env);
    const [[row]] = await db.execute('SELECT content_type,retired_at FROM niuren_media WHERE media_key=? FOR UPDATE', [key]);
    const [[owner]] = await db.execute('SELECT actor_kind,actor_id FROM niuren_media_owners WHERE media_key=? FOR UPDATE', [key]);
    if (!row || row.retired_at || !row.content_type.startsWith(kind === 'images' ? 'image/' : 'video/')) fail(400, '媒体未登记或不可用');
    if (actor.kind === 'bot_service') return botAuthority.verifyMedia(db, actor, key);
    if (!owner || owner.actor_kind !== actor.kind || String(owner.actor_id) !== String(actor.id)) fail(403, '无权关联此媒体');
  }
  async function retireUnusedVideos(db, urls) {
    for (const value of urls.filter(Boolean)) {
      let key;
      try { key = mediaKey(value, 'videos', env); }
      catch { try { key = mediaKey(value, 'images', env); } catch { continue; } }
      const [[media]] = await db.execute('SELECT media_key FROM niuren_media WHERE media_key=? FOR UPDATE', [key]);
      if (!media) continue; // Historical external/unregistered media keep their original delivery.
      const relative = '/api/files/' + key;
      const aliases = [...new Set([value, relative, ...[env.COMMUNITY_URL, env.COMMUNITY_MEDIA_PUBLIC_ORIGIN].filter(Boolean).map(v => new URL(relative,v).href)])];
      const placeholders = aliases.map(() => '?').join(',');
      // Current locking reads avoid retiring an object another committed post still uses.
      const [videos] = await db.execute(`SELECT post_id FROM post_videos WHERE video_url IN (${placeholders}) OR cover_url IN (${placeholders}) LIMIT 1 FOR SHARE`, [...aliases,...aliases]);
      const [images] = await db.execute(`SELECT post_id FROM post_images WHERE image_url IN (${placeholders}) LIMIT 1 FOR SHARE`, aliases);
      const [avatars] = await db.execute(`SELECT id FROM users WHERE avatar IN (${placeholders}) LIMIT 1 FOR SHARE`, aliases);
      const [inline] = await db.execute('SELECT id FROM posts WHERE content LIKE ? LIMIT 1 FOR SHARE', ['%' + relative + '%']);
      if (!videos.length && !images.length && !avatars.length && !inline.length) await db.execute('UPDATE niuren_media SET retired_at=COALESCE(retired_at,NOW()) WHERE media_key=?', [key]);
    }
  }
  async function prepareInTransaction(db, actor, body, old = null, oldImages = [], oldVideo = null, oldTags = []) {
    const desired = body.status === undefined ? 2 : Number(body.status);
    if (![0,1,2,3].includes(desired) || (desired === 3 && actor.kind !== 'admin')) fail(400, '无效的帖子状态');
    // Only an explicit administrator decision may publish or reject. Users always submit for review.
    const status = desired === 1 ? 1 : 2;
    const title = body.title ?? old?.title ?? '';
    const raw = body.content ?? old?.content ?? '';
    if (typeof title !== 'string' || title.length > 200 || typeof raw !== 'string' || Buffer.byteLength(raw) > 60000) fail(400, '标题或正文长度无效');
    const content = body.content === undefined && old ? old.content : actor.kind === 'bot_service' && botAuthority.context(db,actor).sanitized ? raw : sanitizeContent(raw);
    if (status !== 1 && (!title.trim() || !content.trim())) fail(400, '发布时标题和内容不能为空');
    const inlineImages = text => [...text.matchAll(/<img\b[^>]*src="([^"]+)"[^>]*>/gi)].map(m => m[1].replace(/&amp;/g, '&'));
    for (const url of inlineImages(content)) await registered(db, url, 'images', actor, inlineImages(old?.content || ''));
    const category = body.category_id === undefined ? old?.category_id ?? null : body.category_id || null;
    if (category !== null) {
      identifier(category);
      const [[cat]] = await db.execute('SELECT id FROM categories WHERE id=? FOR SHARE', [category]);
      if (!cat) fail(400, '分类不存在');
      if (actor.kind === 'bot_service') {
        const [[enabled]] = await db.execute('SELECT is_enabled FROM categories WHERE id=? FOR SHARE', [category]);
        if (Number(enabled?.is_enabled) !== 1) fail(400, '分类已停用');
      }
  }
    if (actor.kind === 'bot_service' && category === null && status !== 1) fail(400, '请选择启用的分类');
    const type = Number(old?.type ?? body.type ?? 1);
    if (![1,2].includes(type) || (old && body.type !== undefined && Number(body.type) !== type)) fail(400, '无效的发布类型');
    const inputTags = body.tags ?? oldTags;
    if (!Array.isArray(inputTags) || inputTags.length > 20) fail(400, '标签无效');
    const tags = [...new Set(inputTags.map(t => {
      const name = typeof t === 'string' ? t : actor.kind === 'admin' || body.tags === undefined ? t?.name : null;
      if (typeof name !== 'string' || !name.trim() || name.length > 50 || /[<>\x00-\x1f]/.test(name)) fail(400, '标签无效');
    return name.trim();
    }))].sort();
    let images = body.images ?? (body.image_urls === undefined ? oldImages.map(i => i.image_url) : []);
    if (actor.kind === 'admin' && Array.isArray(images)) images = images.map(i => typeof i === 'string' ? i : ['url','preview','src','path','link'].map(k => i?.[k]).find(v => typeof v === 'string'));
    if (body.image_urls !== undefined) {
      if (actor.kind !== 'admin' || !Array.isArray(body.image_urls)) fail(400, '图片无效');
      images = [...(Array.isArray(images) ? images : []), ...body.image_urls];
  }
    if (!Array.isArray(images) || images.length > 20) fail(400, '图片无效');
    images = [...new Set(images)];
    const descriptions = body.imageDescriptions ?? {};
    if (!descriptions || typeof descriptions !== 'object' || Array.isArray(descriptions)) fail(400, '图片描述无效');
    const imageRows = [];
    if (type === 1) for (const url of images) {
      await registered(db, url, 'images', actor, oldImages.map(i => i.image_url));
      const desc = descriptions[url] ?? oldImages.find(i => i.image_url === url)?.description ?? null;
      if (desc !== null && (typeof desc !== 'string' || desc.length > 500)) fail(400, '图片描述无效');
      imageRows.push({ image_url: url, description: desc });
  }
    const video = type === 2 ? { video_url: body.video?.url ?? body.video_url ?? oldVideo?.video_url ?? null,
      cover_url: body.video?.coverUrl ?? body.cover_url ?? oldVideo?.cover_url ?? null } : null;
    if (video?.video_url) await registered(db, video.video_url, 'videos', actor, oldVideo?.video_url ? [oldVideo.video_url] : []);
    if (video?.cover_url) await registered(db, video.cover_url, 'images', actor, oldVideo?.cover_url ? [oldVideo.cover_url] : []);
    if (type === 2 && status !== 1 && !video.video_url) fail(400, '视频不能为空');

    return { desired,status,title,content,category,type,tags,imageRows,video };
  }
  async function save(actor, body, postId = null, requestKey = null, connection = null) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) fail(400, '无效的帖子');
    if (postId !== null) identifier(postId);
    if (requestKey !== null && (typeof requestKey !== 'string' || !/^[\x21-\x7e]{1,128}$/.test(requestKey))) fail(400, '无效的幂等键');
    const run = async db => {
      await authorize(db, actor);
      const requestHash = hash([postId, body]);
      if (requestKey) {
        await db.execute('INSERT INTO niuren_post_requests (actor_kind,actor_id,request_key,request_hash) VALUES (?,?,?,?) ON DUPLICATE KEY UPDATE request_key=request_key', [actor.kind, actor.id, requestKey, requestHash]);
        const [[request]] = await db.execute('SELECT request_hash,result FROM niuren_post_requests WHERE actor_kind=? AND actor_id=? AND request_key=? FOR UPDATE', [actor.kind, actor.id, requestKey]);
        if (request.request_hash !== requestHash) fail(409, '幂等键已用于其他请求');
        if (request.result) return typeof request.result === 'string' ? JSON.parse(request.result) : request.result;
      }
      let old = null, oldImages = [], oldVideo = null, oldTags = [];
      if (postId) {
        [[old]] = await db.execute('SELECT * FROM posts WHERE id=? FOR UPDATE', [postId]);
        if (!old) fail(404, '笔记不存在');
        if (actor.kind === 'user' && String(old.user_id) !== String(actor.id)) fail(403, '无权限修改此笔记');
        [oldImages] = await db.execute('SELECT image_url,description FROM post_images WHERE post_id=? ORDER BY id', [postId]);
        [[oldVideo]] = await db.execute('SELECT video_url,cover_url FROM post_videos WHERE post_id=?', [postId]);
        [oldTags] = await db.execute('SELECT t.id,t.name FROM tags t JOIN post_tags pt ON pt.tag_id=t.id WHERE pt.post_id=?', [postId]);
      }
      const author = old ? String(old.user_id) : actor.kind === 'bot_service' ? botAuthority.context(db,actor).userId : actor.kind === 'admin' ? identifier(body.user_id) : actor.id;
      if (botAuthority) await botAuthority.guardAuthor(db, author, actor);
      if (!old && actor.kind === 'admin') {
        const [[user]] = await db.execute('SELECT id FROM users WHERE id=? AND is_active=1 FOR UPDATE', [author]);
        if (!user) fail(400, '用户不存在或已禁用');
      }
      const { desired,status,title,content,category,type,tags,imageRows,video } = await prepareInTransaction(db,actor,body,old,oldImages,oldVideo,oldTags);
      if (old) await db.execute('UPDATE posts SET title=?,content=?,category_id=?,status=?,type=? WHERE id=?', [title,content,category,status,type,postId]);
      else {
        const [inserted] = await db.execute('INSERT INTO posts (user_id,title,content,category_id,status,type) VALUES (?,?,?,?,?,?)', [author,title,content,category,status,type]);
        postId = String(inserted.insertId);
      }
      if (actor.kind === 'admin' && body.view_count !== undefined) {
        const count = Number(body.view_count);
        if (!Number.isSafeInteger(count) || count < 0) fail(400, '浏览量无效');
        await db.execute('UPDATE posts SET view_count=? WHERE id=?', [count, postId]);
      }
      await db.execute('DELETE FROM post_images WHERE post_id=?', [postId]);
      for (const image of imageRows) await db.execute('INSERT INTO post_images (post_id,image_url,description) VALUES (?,?,?)', [postId,image.image_url,image.description]);
      await db.execute('DELETE FROM post_videos WHERE post_id=?', [postId]);
      if (video?.video_url) await db.execute('INSERT INTO post_videos (post_id,video_url,cover_url) VALUES (?,?,?)', [postId,video.video_url,video.cover_url]);
      await db.execute('DELETE FROM post_tags WHERE post_id=?', [postId]);
      for (const tag of oldTags) await db.execute('UPDATE tags SET use_count=GREATEST(use_count-1,0) WHERE id=?', [tag.id]);
      for (const name of tags) {
        await db.execute('INSERT INTO tags (name) VALUES (?) ON DUPLICATE KEY UPDATE id=LAST_INSERT_ID(id)', [name]);
        const [[tag]] = await db.execute('SELECT id FROM tags WHERE name=?', [name]);
        await db.execute('INSERT INTO post_tags (post_id,tag_id) VALUES (?,?)', [postId,tag.id]);
        await db.execute('UPDATE tags SET use_count=use_count+1 WHERE id=?', [tag.id]);
      }
      if (oldVideo && oldVideo.video_url !== video?.video_url) await retireUnusedVideos(db,
        [oldVideo.video_url, oldVideo.cover_url !== video?.cover_url ? oldVideo.cover_url : null]);
      const revision = randomUUID();
      const snap = { user_id:author,title,content,category_id:category,type,images:imageRows,video,tags };
      await db.execute('INSERT INTO niuren_post_versions (post_id,revision,actor_kind,actor_id,content_hash,snapshot) VALUES (?,?,?,?,?,?)', [postId,revision,actor.kind,actor.id,hash(snap),JSON.stringify(snap)]);
      await event(db, postId, actor, old ? 'edit' : 'create');
      await db.execute("UPDATE audit SET status=2,audit_time=NOW(),remark='版本已替换' WHERE type=3 AND target_id=? AND status=0", [postId]);
      if (status === 2) {
        await db.execute('INSERT INTO audit (type,target_id,status,source) VALUES (3,?,0,1)', [postId]);
        await event(db, postId, actor, 'submit');
      }
      // Trusted bot publication is immediate; ordinary submissions retain moderation.
      if (actor.kind !== 'bot_service' || desired !== 0) await moderation.enqueue(db, postId);
      if (['admin','bot_service'].includes(actor.kind) && desired === 0) {
        const adminId = actor.kind === 'bot_service' ? botAuthority.context(db,actor).adminId : actor.id;
        const approved = actor.kind === 'bot_service' ? await moderation.approveInTransaction(db,postId,adminId,actor) : await moderation.approveInTransaction(db,postId,adminId);
        if (approved.code !== 200) fail(approved.code,approved.message);
      }
      if (actor.kind === 'admin' && desired === 3) await rejectInTransaction(db, actor, postId);
      const result = { code:200, message:old ? '更新成功' : '发布成功', data:{ id: old ? postId : Number(postId) } };
      if (requestKey) await db.execute('UPDATE niuren_post_requests SET result=? WHERE actor_kind=? AND actor_id=? AND request_key=?', [JSON.stringify(result),actor.kind,actor.id,requestKey]);
      return result;
    };
    return connection ? run(connection) : transaction(pool,run);
  }
  async function rejectInTransaction(db, actor, postId) {
    const [[post]] = await db.execute('SELECT status FROM posts WHERE id=? FOR UPDATE', [postId]);
    if (!post) fail(404, '笔记不存在');
    if (Number(post.status) === 3) return { code:200,message:'拒绝发布成功' };
    if (![0,2].includes(Number(post.status))) fail(409, '笔记不在可拒绝状态');
    await moderation.supersede(db, postId);
    await db.execute('UPDATE posts SET status=3 WHERE id=?', [postId]);
    await db.execute('UPDATE audit SET status=2,audit_time=NOW(),admin_id=?,remark=? WHERE type=3 AND target_id=? AND status=0', [actor.id,'管理员拒绝发布',postId]);
    await event(db, postId, actor, 'reject');
    return { code:200,message:'拒绝发布成功' };
  }
  async function review(actor, postId, approve) {
    identifier(postId);
    return transaction(pool, async db => {
      await authorize(db, actor);
      if (actor.kind !== 'admin') fail(403, '需要管理员权限');
      if (botAuthority) {
        const [[post]] = await db.execute('SELECT user_id FROM posts WHERE id=? FOR UPDATE', [postId]);
        if (post) await botAuthority.guardAuthor(db,post.user_id,actor);
      }
      return approve ? moderation.approveInTransaction(db, postId, actor.id) : rejectInTransaction(db, actor, postId);
    });
  }
  async function remove(actor, ids) {
    if (!Array.isArray(ids) || !ids.length || ids.length > 100) fail(400, '无效的帖子列表');
    ids = [...new Set(ids.map(identifier))].sort((a,b) => BigInt(a) < BigInt(b) ? -1 : 1);
    return transaction(pool, async db => {
      await authorize(db, actor);
      for (const id of ids) {
        const [[post]] = await db.execute('SELECT user_id FROM posts WHERE id=? FOR UPDATE', [id]);
        if (!post) fail(404, '笔记不存在');
        if (actor.kind === 'user' && String(post.user_id) !== String(actor.id)) fail(403, '无权限删除此笔记');
        const [videos] = await db.execute('SELECT video_url,cover_url FROM post_videos WHERE post_id=?', [id]);
        await moderation.supersede(db, id);
        await event(db, id, actor, 'delete');
        await db.execute('UPDATE tags t JOIN post_tags pt ON pt.tag_id=t.id SET t.use_count=GREATEST(t.use_count-1,0) WHERE pt.post_id=?', [id]);
        await db.execute('DELETE FROM audit WHERE type=3 AND target_id=?', [id]);
        await db.execute('DELETE FROM likes WHERE target_type=1 AND target_id=?', [id]);
        await db.execute('DELETE FROM notifications WHERE type<>6 AND target_id=?', [id]);
        await db.execute('DELETE FROM posts WHERE id=?', [id]);
        await retireUnusedVideos(db, videos.flatMap(v => [v.video_url,v.cover_url]));
      }
      return { code:200,message:'删除成功' };
    });
  }
  return { prepareInTransaction, createInTransaction:(db,actor,body,key) => save(actor,body,null,key,db), create:(actor,body,key) => save(actor,body,null,key), update:(actor,id,body,key) => save(actor,body,id,key),
    submit:(actor,id,body,key) => save(actor,{...body,status:2},id,key), approve:(actor,id) => review(actor,id,true), reject:(actor,id) => review(actor,id,false), remove };
}
module.exports = { canonicalJSON, STATUS, createPublication, actorFromRequest, transaction, event, mediaKey };
