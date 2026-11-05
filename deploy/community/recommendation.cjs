// SPDX-License-Identifier: AGPL-3.0-or-later
const { randomUUID, createHash } = require('node:crypto');
const TTL = 30 * 60 * 1000;
const MAX_HISTORY = 300;
const validId = value => /^[1-9]\d{0,14}$/.test(String(value));
function history(value) {
  return new Set(String(value || '').split(',').filter(validId).slice(0, MAX_HISTORY));
}
function heat(post, now) {
  const age = Math.max(0, (now - new Date(post.created_at).getTime()) / 3600000) || 0;
  return (Math.log1p(Math.max(0, Number(post.view_count) || 0)) +
    3 * Math.max(0, Number(post.like_count) || 0) +
    5 * Math.max(0, Number(post.collect_count) || 0) +
    2 * Math.max(0, Number(post.comment_count) || 0) + 1) / Math.pow(age + 2, 1.2);
}
// All candidates survive. Recent reads follow unseen items; mere impressions get a short penalty.
function rank(posts, { read = new Set(), shown = new Set(), seed = randomUUID(), now = Date.now() } = {}) {
  const random = id => createHash('sha256').update(seed + ':' + id).digest().readUInt32BE(0);
  const newest = (a, b) => new Date(b.created_at) - new Date(a.created_at) || b.id - a.id;
  const output = [];
  let lastAuthor;
  const recentShown = new Set([...shown].slice(0, 12));
  for (const tier of [0, 1, 2, 3]) {
    const candidates = posts.filter(p => (read.has(String(p.id)) ? 3 : recentShown.has(String(p.id)) ? 2 : shown.has(String(p.id)) ? 1 : 0) === tier);
    const queues = [
      [...candidates].sort(newest),
      [...candidates].sort((a,b) => heat(b, now) - heat(a, now) || newest(a,b)),
      [...candidates].sort((a,b) => random(a.id) - random(b.id) || newest(a,b))
    ];
    const used = new Set();
    // Each twelve-item cycle selects six latest, four hot and two exploration items.
    const pattern = [0,1,0,2,0,1,0,1,0,2,0,1];
    while (used.size < candidates.length) {
      const queue = queues[pattern[output.length % pattern.length]];
      const remaining = queue.filter(p => !used.has(String(p.id)));
      const post = remaining.find(p => p.user_id !== lastAuthor) || remaining[0];
      used.add(String(post.id));
      output.push(String(post.id));
      lastAuthor = post.user_id;
    }
  }
  return output;
}
function createFeed({ now = Date.now, maxSessions = 200 } = {}) {
  const sessions = new Map();
  return {
    async page(pool, query) {
      const page = Number(query.page || 1), limit = Number(query.limit || 20);
      const type = query.type ? Number(query.type) : null;
      if (!Number.isSafeInteger(page) || page < 1 || !Number.isSafeInteger(limit) || limit < 1 || limit > 50 || (type !== null && ![1,2].includes(type))) {
        throw Object.assign(new Error('推荐分页参数无效'), { status: 400 });
      }
      for (const [key, session] of sessions) if (session.expires <= now()) sessions.delete(key);
      let token = query.feed, session = sessions.get(token);
      if (token && (!session || session.type !== type || session.limit !== limit)) {
        throw Object.assign(new Error('本轮推荐已过期，请刷新换一批'), { status: 409 });
      }
      if (!session) {
        if (page !== 1) throw Object.assign(new Error('请刷新后继续浏览'), { status: 409 });
        const [posts] = await pool.execute('SELECT id, user_id, created_at, view_count, like_count, collect_count, comment_count FROM posts WHERE status = 0' + (type ? ' AND type = ?' : ''), type ? [type] : []);
        token = randomUUID();
        session = { ids: rank(posts, { read: history(query.read), shown: history(query.shown), now: now() }), type, limit, expires: now() + TTL };
        while (sessions.size >= maxSessions) sessions.delete(sessions.keys().next().value);
        sessions.set(token, session);
      }
      // Slice the frozen order before rechecking visibility. Removed posts leave gaps, never shift pages.
      return { ids: session.ids.slice((page - 1) * limit, page * limit), total: session.ids.length, token, page, limit };
    }
  };
}
module.exports = { rank, heat, history, createFeed };
