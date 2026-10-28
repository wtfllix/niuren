// SPDX-License-Identifier: AGPL-3.0-or-later
// Adapter for ZTMYO/XiaoShiLiu. No main-site cookies or passwords cross origins.
const { randomBytes, createHash, timingSafeEqual } = require('node:crypto');
const jwt = require('jsonwebtoken');
const { pool, jwt: jwtConfig } = require('./config/config');
const ipLocation = require('./utils/ipLocation');
const hash = value => createHash('sha256').update(value).digest('hex');
const stateCookie = 'niu_sso_state';
const bootstrapCookie = 'niu_sso_bootstrap';
const currentCivilityVersion = 1;

function origin(value) {
  const url = new URL(value);
  if (url.username || url.password || url.pathname !== '/' || url.search || url.hash) throw new Error('SSO requires origins');
  if (url.protocol !== 'https:' && !(process.env.NODE_ENV !== 'production' && ['localhost', '127.0.0.1'].includes(url.hostname) && url.protocol === 'http:')) throw new Error('SSO requires HTTPS');
  return url.origin;
}
const site = origin(process.env.NIUREN_SITE_URL);
const community = origin(process.env.COMMUNITY_URL);
const secret = process.env.COMMUNITY_SSO_SECRET;
if (!secret || secret.length < 32 || !process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32 || secret === process.env.JWT_SECRET || site === community) throw new Error('Invalid community secrets/origins');
const cookieOptions = { httpOnly: true, secure: community.startsWith('https:'), sameSite: 'lax', path: '/api/niuren' };

function cookie(req, name) {
  return (req.headers.cookie || '').split(';').map(v => v.trim()).find(v => v.startsWith(`${name}=`))?.slice(name.length + 1);
}
function equal(a, b) {
  return typeof a === 'string' && typeof b === 'string' && a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
}
async function mainSession(userId, sessionId) {
  const response = await fetch(`${site}/api/community/session`, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(5000),
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${secret}` },
    body: JSON.stringify({ userId, sessionId })
  });
  if (!response.ok) throw new Error('Main account verification unavailable');
  return response.json();
}
const denied = res => res.status(401).json({ code: 401, message: '请使用主站账号登录。' });
const adminBridge = require('./niuren-admin-bridge.cjs').createAdminBridge({
  pool, jwt, jwtSecret: jwtConfig.secret, community, mainSession,
  allowedIds: () => process.env.COMMUNITY_ADMIN_MAIN_IDS || ''
});

// Called BEFORE upstream route imports capture their auth middleware.
function installAuth() {
  const auth = require('./middleware/auth');
  const { verifyToken, extractTokenFromHeader } = require('./utils/jwt');
  for (const name of ['authenticateToken', 'optionalAuth']) {
    const original = auth[name];
    auth[name] = async (req, res, next) => {
      try {
        const token = extractTokenFromHeader(req);
        if (!token) return original(req, res, next);
        const decoded = verifyToken(token);
        if (decoded.type === 'admin') {
          if (await adminBridge.verifyAdmin(decoded, token)) return original(req, res, next);
          return denied(res);
        }
        const [rows] = await pool.execute('SELECT main_id, session_id FROM niuren_sessions WHERE token_hash=?', [hash(token)]);
        const valid = rows.length && (await mainSession(rows[0].main_id, rows[0].session_id)).active;
        if (valid) return original(req, res, next);
      } catch { /* Fail closed, including main-site outages. Never log credentials. */ }
      if (name === 'optionalAuth') {
        delete req.headers.authorization;
        req.user = null;
        return next();
      }
      return denied(res);
    };
  }
}

function mount(app) {
  app.use('/api/niuren', (req, res, next) => {
    res.set({ 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
    next();
  });
  app.get('/api/niuren/ready', async (req, res) => {
    try {
      if (!equal(req.headers.authorization, `Bearer ${secret}`)) return res.status(401).end();
      const fs = require('node:fs/promises');
      const path = require('node:path');
      const marker = await fs.readFile(path.join(process.env.COMMUNITY_MEDIA_DIR || '/app/uploads', '.community-ready'), 'utf8');
      return res.status(marker.trim() === 'ready' ? 204 : 503).end();
    } catch { return res.status(503).end(); }
  });
  const { authenticateToken } = require('./middleware/auth');
  adminBridge.mount(app, authenticateToken);
  const profileState = async userId => {
    const [rows] = await pool.execute('SELECT a.user_id, p.completed_at FROM niuren_accounts a LEFT JOIN niuren_profile_setup p ON p.user_id=a.user_id WHERE a.user_id=?', [userId]);
    return rows[0];
  };
  const civilityState = async userId => {
    const [rows] = await pool.execute('SELECT a.user_id, c.version, c.acknowledged_at FROM niuren_accounts a LEFT JOIN niuren_civility_ack c ON c.user_id=a.user_id WHERE a.user_id=?', [userId]);
    return rows[0];
  };
  app.get('/api/niuren/profile-setup', authenticateToken, async (req, res) => {
    try {
      const state = req.user && await profileState(req.user.id);
      if (!state) return denied(res);
      return res.json({ code: 200, data: { needsSetup: !state.completed_at } });
    } catch { return res.status(503).json({ code: 503, message: '暂时无法读取资料设置，请稍后重试。' }); }
  });
  app.post('/api/niuren/profile-setup', authenticateToken, async (req, res) => {
    try {
      const state = req.user && await profileState(req.user.id);
      if (!state) return denied(res);
      // Use the authenticated identity only; saving or skipping is remembered across devices.
      await pool.execute('INSERT INTO niuren_profile_setup (user_id) VALUES (?) ON DUPLICATE KEY UPDATE user_id=user_id', [req.user.id]);
      return res.json({ code: 200, data: { needsSetup: false } });
    } catch { return res.status(503).json({ code: 503, message: '设置未保存，请重试。' }); }
  });
  app.get('/api/niuren/civility', authenticateToken, async (req, res) => {
    try {
      const state = req.user && await civilityState(req.user.id);
      if (!state) return denied(res);
      const acknowledgedVersion = Number(state.version) || 0;
      return res.json({ code: 200, data: {
        currentVersion: currentCivilityVersion,
        acknowledgedVersion,
        acknowledgedAt: state.acknowledged_at || null,
        needsAck: acknowledgedVersion < currentCivilityVersion
      } });
    } catch { return res.status(503).json({ code: 503, message: '暂时无法读取文明须知状态，请稍后重试。' }); }
  });
  app.post('/api/niuren/civility', authenticateToken, async (req, res) => {
    try {
      const state = req.user && await civilityState(req.user.id);
      if (!state) return denied(res);
      // The current policy version is server-owned; clients cannot skip an updated notice.
      await pool.execute('INSERT INTO niuren_civility_ack (user_id, version) VALUES (?, ?) ON DUPLICATE KEY UPDATE version=VALUES(version), acknowledged_at=CURRENT_TIMESTAMP', [req.user.id, currentCivilityVersion]);
      return res.json({ code: 200, data: { currentVersion: currentCivilityVersion, acknowledgedVersion: currentCivilityVersion, needsAck: false } });
    } catch { return res.status(503).json({ code: 503, message: '文明须知确认未保存，请重试。' }); }
  });
  app.use('/api/upload/video', (req, res, next) => {
    if (process.env.COMMUNITY_VIDEO_ENABLED !== 'true') return res.status(403).json({ code: 403, message: '视频投稿暂未开放，请先发布图文。' });
    next();
  });
  app.use('/api/posts', (req, res, next) => {
    if (req.method === 'POST' || req.method === 'PUT') {
      // Public clients may save drafts or submit for review; approval belongs to /api/admin.
      req.body.status = Number(req.body.status) === 1 ? 1 : 2;
      if (Number(req.body.type) === 2 && process.env.COMMUNITY_VIDEO_ENABLED !== 'true') return res.status(403).json({ code: 403, message: '视频投稿暂未开放，请先发布图文。' });
    }
    next();
  });
  app.get('/api/niuren/start', (req, res) => {
    const state = randomBytes(32).toString('hex');
    res.cookie(stateCookie, state, { ...cookieOptions, maxAge: 300000 });
    res.redirect(303, `${site}/api/community/authorize?state=${state}`);
  });
  app.get('/api/niuren/callback', async (req, res) => {
    let client;
    try {
      if (typeof req.query.ticket !== 'string' || req.query.ticket.length > 4096) return denied(res);
      const claims = jwt.verify(req.query.ticket, secret, { algorithms: ['HS256'], issuer: site, audience: community, maxAge: '60s' });
      if (!/^[a-f0-9]{64}$/.test(claims.state) || !equal(claims.state, cookie(req, stateCookie))) return denied(res);
      if (typeof claims.sub !== 'string' || !claims.sub || claims.sub.length > 128 || typeof claims.sid !== 'string' || claims.sid.length > 128 || typeof claims.jti !== 'string') return denied(res);
      const active = await mainSession(claims.sub, claims.sid);
      const expires = Math.min(Date.parse(active.expiresAt), Date.now() + 7 * 86400000);
      if (!active.active || !Number.isFinite(expires) || expires <= Date.now()) return denied(res);
      client = await pool.getConnection();
      await client.beginTransaction();
      // Unique JTI consumption and identity mapping share the session transaction.
      await client.execute('DELETE FROM niuren_tickets WHERE expires_at<NOW()', []);
      await client.execute('INSERT INTO niuren_tickets (jti, expires_at) VALUES (?, FROM_UNIXTIME(?))', [claims.jti, claims.exp]);
      await client.execute('INSERT INTO niuren_accounts (main_id) VALUES (?) ON DUPLICATE KEY UPDATE main_id=main_id', [claims.sub]);
      const [accounts] = await client.execute('SELECT user_id FROM niuren_accounts WHERE main_id=? FOR UPDATE', [claims.sub]);
      let userId = accounts[0].user_id;
      if (!userId) {
        const publicId = `niu_${hash(claims.sub).slice(0, 40)}`;
        const nickname = typeof claims.name === 'string' ? claims.name.slice(0, 100) : '牛棚居民';
        const [created] = await client.execute('INSERT INTO users (user_id, nickname, password, email) VALUES (?, ?, NULL, NULL)', [publicId, nickname || '牛棚居民']);
        userId = created.insertId;
        await client.execute('UPDATE niuren_accounts SET user_id=? WHERE main_id=?', [userId, claims.sub]);
      }
      const [users] = await client.execute('SELECT is_active FROM users WHERE id=?', [userId]);
      if (!users[0]?.is_active) throw new Error('Community account unavailable');
      const token = jwt.sign({ userId, jti: randomBytes(16).toString('hex'), exp: Math.floor(expires / 1000) }, jwtConfig.secret, { algorithm: 'HS256' });
      await client.execute('INSERT INTO user_sessions (user_id, token, expires_at) VALUES (?, ?, ?)', [userId, token, new Date(expires)]);
      await client.execute('INSERT INTO niuren_sessions (token_hash, main_id, session_id) VALUES (?, ?, ?)', [hash(token), claims.sub, claims.sid]);
      await client.commit();
      // Resolve optional location after releasing authentication locks/connections.
      client.release();
      client = null;
      try { await ipLocation.updateUserLocation(pool, userId, req); } catch { /* Location never blocks login. */ }
      res.clearCookie(stateCookie, cookieOptions);
      res.cookie(bootstrapCookie, token, { ...cookieOptions, maxAge: 60000 });
      return res.redirect(303, '/?niuren=1');
    } catch {
      if (client) await client.rollback();
      return res.status(401).send('社区登录未完成，请返回主站重试。');
    } finally { client?.release(); }
  });
  app.get('/api/niuren/bootstrap', async (req, res) => {
    const token = cookie(req, bootstrapCookie);
    res.clearCookie(bootstrapCookie, cookieOptions);
    if (!token) return denied(res);
    // The frontend receives only the community token, never the main session.
    return res.json({ token });
  });
  app.use('/api/auth', (req, res, next) => {
    if (req.path.startsWith('/admin/') || req.path === '/me' || req.path === '/logout') return next();
    return res.status(403).json({ code: 403, message: '账号登录和安全设置请前往主站。' });
  });
  app.use('/api/users', (req, res, next) => {
    if (req.method === 'PUT' && /^\/[^/]+\/?$/.test(req.path) && req.body) delete req.body.location;
    if ((req.method === 'PUT' && /^\/[^/]+\/password\/?$/.test(req.path)) || (req.method === 'DELETE' && /^\/[^/]+\/?$/.test(req.path))) {
      return res.status(403).json({ code: 403, message: '账号安全设置请前往主站。' });
    }
    next();
  });
}

module.exports = { installAuth, mount };
