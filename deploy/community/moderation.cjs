// SPDX-License-Identifier: AGPL-3.0-or-later
const fs = require('node:fs/promises');
const path = require('node:path');
const { canonicalJSON } = require('./publication.cjs');
const { randomUUID } = require('node:crypto');
const { configuration, createClient, hash } = require('./moderation-client.cjs');

function imageKey(value, env) {
  const base = new URL(env.COMMUNITY_URL);
  const url = new URL(value, base);
  const origins = [base.origin];
  if (env.COMMUNITY_MEDIA_PUBLIC_ORIGIN) origins.push(new URL(env.COMMUNITY_MEDIA_PUBLIC_ORIGIN).origin);
  if (url.protocol !== 'https:' || !origins.includes(url.origin) || url.username || url.password || url.search || url.hash
    || !/^\/api\/files\/images\/[a-zA-Z0-9][a-zA-Z0-9_.-]{0,179}\.(png|jpg|jpeg|webp|gif)$/i.test(url.pathname)) throw new Error('unsupported_image');
  return { key: url.pathname.slice('/api/files/'.length), url: url.href };
}

async function snapshot(db, postId, env, lock = false) {
  const suffix = lock ? ' FOR UPDATE' : '';
  const [[post]] = await db.execute('SELECT id, user_id, title, content, category_id, type, status FROM posts WHERE id=?' + suffix, [postId]);
  if (!post) return null;
  const [images] = await db.execute('SELECT image_url, description FROM post_images WHERE post_id=? ORDER BY id' + suffix, [postId]);
  const [tags] = await db.execute('SELECT t.name FROM tags t JOIN post_tags pt ON pt.tag_id=t.id WHERE pt.post_id=? ORDER BY t.id' + suffix, [postId]);
  const media = [];
  for (const image of images) {
    let ref;
    try { ref = imageKey(image.image_url, env); }
    catch { media.push({ unsupported: true }); continue; }
    // SQL failures must abort the transaction, especially MySQL deadlock rollbacks.
    const [[row]] = await db.execute('SELECT media_key, sha256, byte_size, content_type, retired_at FROM niuren_media WHERE media_key=?' + suffix, [ref.key]);
    media.push({ ...ref, ...row });
  }
  const contentHash = hash(JSON.stringify([String(post.user_id), post.title, post.content, post.category_id, post.type, images, tags, media]));
  return { post, images, tags, media, contentHash };
}

function textParts(snap) {
  // Preserve markup and all user text, including image descriptions; never truncate long posts.
  const content = JSON.stringify({ title: snap.post.title, content: snap.post.content,
    tags: snap.tags.map(t => t.name), imageDescriptions: snap.images.map(i => i.description || '') });
  const chars = Array.from(content); const parts = [];
  for (let start = 0; start < chars.length; start += 1600) parts.push(chars.slice(start, start + 1800).join(''));
  return parts;
}

function createModeration({ pool, env = process.env, client, mentions, notifications, recordEvent = async () => {}, beforePublish = async () => {} } = {}) {
  const config = configuration(env);
  const api = client || (config.enabled ? createClient(config) : null);

  async function transaction(fn) {
    const db = await pool.getConnection();
    try { await db.beginTransaction(); const result = await fn(db); await db.commit(); return result; }
    catch (error) { await db.rollback(); throw error; }
    finally { db.release(); }
  }

  // Called inside the same transaction as the complete user post/media/tag write.
  async function enqueue(db, postId) {
    if (!config.enabled) return;
    const snap = await snapshot(db, postId, env, true);
    if (!snap) return;
    await db.execute("UPDATE niuren_moderation_jobs SET state='superseded', lease_token=NULL WHERE post_id=? AND state<>'superseded'", [postId]);
    if (Number(snap.post.status) !== 2) return;
    // Close prior decisions: the new submission must not inherit an earlier approval.
    const [[pending]] = await db.execute('SELECT id FROM audit WHERE type=3 AND target_id=? AND status=0 LIMIT 1', [postId]);
    if (!pending) await db.execute('INSERT INTO audit (type,target_id,status,source,remark) VALUES (3,?,0,1,?)', [postId, '等待图文机审']);
    else await db.execute('UPDATE audit SET remark=? WHERE type=3 AND target_id=? AND status=0', ['等待当前版本图文机审', postId]);
    await db.execute('INSERT INTO niuren_moderation_jobs (post_id,revision,content_hash,policy_hash,state) VALUES (?,?,?,?,?)',
      [postId, randomUUID(), snap.contentHash, config.policyHash, 'pending']);
  }

  async function supersede(db, postId) {
    if (config.enabled) await db.execute("UPDATE niuren_moderation_jobs SET state='superseded', lease_token=NULL WHERE post_id=? AND state<>'superseded'", [postId]);
  }
  async function cancel(postId) {
    return transaction(async db => {
      await db.execute('SELECT id FROM posts WHERE id=? FOR UPDATE', [postId]);
      await supersede(db, postId);
    });
  }

  async function publish(db, snap, adminId = null, actor = null) {
    // Caller holds the post lock. A second reviewer/worker cannot publish twice.
    if (Number(snap.post.status) !== 2) return false;
    const postId = String(snap.post.id);
    await beforePublish(db,snap,actor);
    await db.execute('UPDATE posts SET status=0 WHERE id=? AND status=2', [postId]);
    const [[pending]] = await db.execute('SELECT id FROM audit WHERE type=3 AND target_id=? AND status=0 LIMIT 1', [postId]);
    if (!pending) await db.execute('INSERT INTO audit (type,target_id,status,source) VALUES (3,?,0,1)', [postId]);
    await db.execute('UPDATE audit SET status=1,audit_time=NOW(),admin_id=?,remark=? WHERE type=3 AND target_id=? AND status=0',
      [adminId, actor?.kind === 'bot_service' ? '机器人直接发布（无需审核）' : adminId === null ? '阿里云图文机审通过，自动发布' : '管理员审核通过', postId]);
    const retainedMentionIds = [];
    if (mentions && notifications && mentions.hasMentions(snap.post.content || '')) {
      const ids = new Set(mentions.extractMentionedUsers(snap.post.content).map(u => u.userId));
      for (const id of ids) {
        const [[user]] = await db.execute('SELECT id FROM users WHERE user_id=?', [id]);
        if (!user || String(user.id) === String(snap.post.user_id)) continue;
        retainedMentionIds.push(user.id);
        const [[exists]] = await db.execute('SELECT id FROM notifications WHERE type=8 AND target_id=? AND sender_id=? AND user_id=? LIMIT 1', [postId, snap.post.user_id, user.id]);
        if (!exists) await notifications.insertNotification(db, notifications.createNotificationData({
          userId: user.id, senderId: snap.post.user_id, type: notifications.TYPES.MENTION, targetId: postId
        }));
      }
    }
    if (mentions && notifications) {
      // Editing away a mention removes its notification only when that revision is published.
      await db.execute('DELETE FROM notifications WHERE type=8 AND target_id=? AND sender_id=?' +
        (retainedMentionIds.length ? ' AND user_id NOT IN (' + retainedMentionIds.map(() => '?').join(',') + ')' : ''),
        [postId, snap.post.user_id, ...retainedMentionIds]);
    }
    await recordEvent(db, postId, actor?.kind === 'bot_service' ? actor : { kind: adminId === null ? 'moderation' : 'admin', id: adminId === null ? 'machine' : String(adminId) }, 'publish');
    return true;
  }

  async function approveInTransaction(db, postId, adminId, actor = null) {
    const snap = await snapshot(db, postId, env, true);
    if (!snap) return { code: 404, message: '笔记不存在' };
    if (Number(snap.post.status) !== 2) return { code: 409, message: '笔记已不在待审核状态，请刷新列表' };
    // When disabled on an older schema, ordinary manual approval still works.
    if (config.enabled) await db.execute("UPDATE niuren_moderation_jobs SET state='superseded',lease_token=NULL WHERE post_id=? AND state<>'superseded'", [postId]);
    await publish(db, snap, adminId, actor);
    if (config.enabled && actor?.kind !== 'bot_service') await db.execute('INSERT INTO niuren_moderation_jobs (post_id,revision,content_hash,policy_hash,state,result) VALUES (?,?,?,?,?,?)',
      [postId, randomUUID(), snap.contentHash, config.policyHash, 'human_approved', JSON.stringify({ reason: 'human_approved' })]);
    return { code: 200, message: '审核通过成功' };
  }
  async function approve(postId, adminId) {
    return transaction(db => approveInTransaction(db, postId, adminId));
  }

  async function claim() {
    return transaction(async db => {
      const [[job]] = await db.execute(`SELECT * FROM niuren_moderation_jobs
        WHERE (state IN ('pending','retry') AND available_at<=NOW()) OR (state='processing' AND lease_until<NOW())
        ORDER BY id LIMIT 1 FOR UPDATE SKIP LOCKED`);
      if (!job) return null;
      if (job.attempts >= 3) {
        await db.execute("UPDATE niuren_moderation_jobs SET state='review',lease_token=NULL,result=? WHERE id=?", [JSON.stringify({ reason: 'retry_exhausted' }), job.id]);
        return null;
      }
      const token = randomUUID();
      await db.execute("UPDATE niuren_moderation_jobs SET state='processing',attempts=attempts+1,lease_token=?,lease_until=DATE_ADD(NOW(),INTERVAL 15 MINUTE) WHERE id=?", [token, job.id]);
      return { ...job, attempts: job.attempts + 1, lease_token: token };
    });
  }

  async function checkedImage(media,{manual=false}={}) {
    const supported = manual ? ['image/jpeg','image/png','image/webp','image/gif'] : ['image/jpeg','image/png','image/webp'];
    if (!media.sha256 || media.retired_at || media.unsupported || !supported.includes(media.content_type)) throw new Error('unsupported_image');
    const file = path.resolve(env.COMMUNITY_MEDIA_DIR || '/app/uploads', media.key);
    const stat = await fs.lstat(file);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 10 * 1024 * 1024 || await fs.realpath(file) !== file) throw new Error('unsupported_image');
    const data = await fs.readFile(file);
    if (data.length !== Number(media.byte_size) || hash(data) !== media.sha256) throw new Error('media_changed');
    // The synchronous image API checks one frame only. Animated images stay manual.
    if (!manual && media.content_type === 'image/webp' && data.includes(Buffer.from('ANIM'))) throw new Error('unsupported_image');
    if (!manual && media.content_type === 'image/png' && data.includes(Buffer.from('acTL'))) throw new Error('unsupported_image');
  }

  async function inspect(snap, job, persist = true) {
    if (Number(snap.post.type) !== 1) return { reason: 'unsupported_video', checks: [] };
    // Inline media not represented by post_images cannot be silently skipped.
    if (/<(?:img|video|audio|iframe|svg)\b|!\[[^\]]*\]\(/i.test(snap.post.content || '')) return { reason: 'unsupported_inline_media', checks: [] };
    const parts = textParts(snap);
    if (parts.length > 16 || snap.images.length > 20) return { reason: 'manual_size_limit', checks: [] };
    for (const media of snap.media) {
      try { await checkedImage(media); } catch { return { reason: 'unsupported_or_changed_image', checks: [] }; }
    }
    const previous = typeof job.result === 'string' ? JSON.parse(job.result) : job.result;
    const checks = Array.isArray(previous?.checks) ? [...previous.checks] : [];
    const work = [...parts.map((text, index) => ({ key: `text-${index}`, run: id => api.text(text, id) })),
      ...snap.media.map((media, index) => ({ key: `image-${index}`, run: id => api.image(media.url, id) }))];
    for (const item of work) {
      if (checks.some(c => c.key === item.key && c.riskLevel === 'none')) continue;
      let check;
      try { check = await item.run(`${job.revision}.${item.key}`); }
      catch { return { reason: 'provider_unavailable', checks, retry: true }; }
      checks.push({ key: item.key, ...check });
      // Persist progress; retry completed checks neither loses results nor repeats billable requests.
      const [saved] = persist ? await pool.execute("UPDATE niuren_moderation_jobs SET result=? WHERE id=? AND state='processing' AND lease_token=?",
        [JSON.stringify({ checks }), job.id, job.lease_token]) : [{ affectedRows:1 }];
      if (!saved.affectedRows) return { reason: 'superseded', checks };
      if (check.riskLevel !== 'none') return { reason: 'risk_detected', checks };
    }
    return { reason: 'clean', checks };
  }

  async function finish(job, result) {
    await transaction(async db => {
      const snap = await snapshot(db, job.post_id, env, true);
      const [[current]] = await db.execute('SELECT state,lease_token FROM niuren_moderation_jobs WHERE id=? FOR UPDATE', [job.id]);
      if (!current || current.state !== 'processing' || current.lease_token !== job.lease_token) return;
      let state = result.retry && job.attempts < 3 ? 'retry' : 'review';
      if (!snap || Number(snap.post.status) !== 2 || snap.contentHash !== job.content_hash || job.policy_hash !== config.policyHash) {
        state = 'superseded'; result = { ...result, reason: 'content_or_policy_changed' };
      } else if (result.reason === 'clean' && config.autoPublish) {
        await publish(db, snap); state = 'approved';
      }
      await db.execute('UPDATE niuren_moderation_jobs SET state=?,result=?,lease_token=NULL,lease_until=NULL,available_at=DATE_ADD(NOW(),INTERVAL ? SECOND) WHERE id=?',
        [state, JSON.stringify(result), 30 * 2 ** job.attempts, job.id]);
    });
  }

  let busy = false;
  async function tick() {
    if (!config.enabled || busy) return;
    busy = true;
    try {
      const job = await claim();
      if (!job) return;
      // No API calls on a stale submission, changed policy, or manually resolved post.
      const snap = await transaction(db => snapshot(db, job.post_id, env, true));
      if (!snap || Number(snap.post.status) !== 2 || snap.contentHash !== job.content_hash || job.policy_hash !== config.policyHash) {
        await finish(job, { reason: 'content_or_policy_changed', checks: [] }); return;
      }
      await finish(job, await inspect(snap, job));
    } catch { console.error('社区机审任务暂未完成，将保留待审并恢复重试。'); }
    finally { busy = false; }
  }
  function start() {
    if (!config.enabled) return null;
    void tick(); const timer = setInterval(() => void tick(), 5000); timer.unref(); return timer;
  }

  async function summary(postId) {
    if (!config.enabled) return { state: 'disabled', result: null };
    const [[job]] = await pool.execute('SELECT state,attempts,result,updated_at FROM niuren_moderation_jobs WHERE post_id=? ORDER BY id DESC LIMIT 1', [postId]);
    if (!job) return { state: 'manual', result: null };
    return { ...job, result: typeof job.result === 'string' ? JSON.parse(job.result) : job.result };
  }
  async function isCurrentApproved(db, postId) {
    // A direct bot publication deliberately has no machine job. Recognize its
    // committed publication record before consulting the ordinary UGC policy,
    // otherwise a local keyword patrol sends it back to review indefinitely.
    const [[direct]] = await db.execute(`SELECT bp.post_id FROM niuren_bot_publications bp
      JOIN posts p ON p.id=bp.post_id AND p.status=0
      JOIN niuren_bot_accounts b ON b.id=bp.bot_id AND b.user_id=p.user_id
      JOIN niuren_bot_drafts d ON d.id=bp.draft_id AND d.bot_id=bp.bot_id
        AND d.revision_id=bp.revision_id AND d.status='published'
      WHERE bp.post_id=? LIMIT 1`, [postId]);
    if (direct) return true;
    if (!config.enabled) return null;
    const snap = await snapshot(db, postId, env);
    const [[job]] = await db.execute('SELECT state,content_hash FROM niuren_moderation_jobs WHERE post_id=? ORDER BY id DESC LIMIT 1', [postId]);
    return Boolean(snap && job && ['approved', 'human_approved'].includes(job.state) && snap.contentHash === job.content_hash);
  }
  async function draftEvidence(db, body, userId) {
    const images = (body.images || []).map(url => ({ image_url:url, description:body.imageDescriptions?.[url] || null }));
    // Manual review may cover inline images that the machine inspector cannot check.
    for (const match of (body.content || '').matchAll(/<img\b[^>]*src="([^"]+)"[^>]*>/gi)) {
      if (!images.some(image => image.image_url === match[1])) images.push({image_url:match[1],description:null});
    }
    const media = [];
    for (const image of images) {
      const ref = imageKey(image.image_url,env);
      const [[row]] = await db.execute('SELECT media_key,sha256,byte_size,content_type,retired_at FROM niuren_media WHERE media_key=?', [ref.key]);
      media.push({...ref,...row});
    }
    const snap = { post:{user_id:String(userId),title:body.title,content:body.content,category_id:body.category_id,type:body.type || 1,status:2},
      images,tags:(body.tags || []).map(name => ({name})),media };
    return { snap, hash:hash(canonicalJSON([String(userId),body,media,config.policyHash])) };
  }
  async function checkDraft(body,userId,revision) {
    const evidence = await draftEvidence(pool,body,userId);
    if (!config.enabled) return {hash:evidence.hash,policyHash:config.policyHash,result:{reason:'moderation_disabled',checks:[]}};
    return {hash:evidence.hash,policyHash:config.policyHash,result:await inspect(evidence.snap,{revision,result:null},false)};
  }
  async function verifyDraft(db,body,userId,expectedHash,policyHash,{manual=false}={}) {
    if ((!manual && !config.enabled) || policyHash !== config.policyHash) return false;
    const evidence = await draftEvidence(db,body,userId);
    if (evidence.hash !== expectedHash) return false;
    for (const media of evidence.snap.media) {
      try { await checkedImage(media,{manual}); } catch { return false; }
    }
    return true;
  }
  return { draftEvidence, checkDraft, verifyDraft, enqueue, cancel, supersede, approve, approveInTransaction, tick, start, summary, isCurrentApproved, config };
}

module.exports = { createModeration, imageKey, textParts, snapshot };
