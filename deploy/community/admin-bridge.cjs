// SPDX-License-Identifier: AGPL-3.0-or-later
// Community-only admin delegation. Main-site roles/passwords are never copied or changed.
const { randomBytes, createHash } = require('node:crypto');

function createAdminBridge({ pool, jwt, jwtSecret, community, mainSession, allowedIds }) {
  const hash = value => createHash('sha256').update(value).digest('hex');
  const allowed = id => typeof id === 'string' && allowedIds().split(',').map(value => value.trim()).filter(Boolean).some(value => /^[A-Za-z0-9_-]{1,128}$/.test(value) && value === id);
  const reserved = username => typeof username === 'string' && username.startsWith('niu_sso_');
  async function verifyAdmin(decoded, token) {
    // Preserve independently provisioned emergency administrators.
    if (decoded.niu === undefined) return !reserved(decoded.username);
    if (decoded.niu !== 1) return false;
    const [rows] = await pool.execute('SELECT main_id, session_id FROM niuren_sessions WHERE token_hash=?', [hash(token)]);
    if (rows.length !== 1 || !allowed(rows[0].main_id)) return false;
    return (await mainSession(rows[0].main_id, rows[0].session_id)).active === true;
  }
  function mount(app, authenticateToken) {
    app.use('/api/auth/admin/login', (req, res, next) => {
      if (reserved(req.body?.username)) return res.status(403).json({ code: 403, message: '此管理员账号仅支持主站登录。' });
      return next();
    });
    app.post('/api/niuren/admin-session', authenticateToken, async (req, res) => {
      let client;
      try {
        if (req.headers.origin && req.headers.origin !== community) return res.status(403).json({ code: 403, message: '请从社区管理页面登录。' });
        if (!req.user?.id || req.user.type === 'admin') return res.status(403).json({ code: 403, message: '请先使用主站账号登录社区。' });
        const authorization = req.headers.authorization;
        if (typeof authorization !== 'string' || !authorization.startsWith('Bearer ')) return res.status(401).json({ code: 401, message: '请重新登录主站。' });
        const [rows] = await pool.execute('SELECT s.main_id, s.session_id FROM niuren_sessions s JOIN niuren_accounts a ON a.main_id=s.main_id WHERE s.token_hash=? AND a.user_id=?', [hash(authorization.slice(7)), req.user.id]);
        if (rows.length !== 1 || !allowed(rows[0].main_id)) return res.status(403).json({ code: 403, message: '此主站账号没有社区管理权限。' });
        const identity = rows[0];
        const session = await mainSession(identity.main_id, identity.session_id);
        const expires = Math.min(Date.parse(session.expiresAt), Date.now() + 3600000);
        if (session.active !== true || !Number.isFinite(expires) || expires <= Date.now()) return res.status(401).json({ code: 401, message: '主站登录已失效，请重新登录。' });
        const username = 'niu_sso_' + hash(identity.main_id).slice(0, 32);
        client = await pool.getConnection();
        await client.beginTransaction();
        // This password is random, never exposed, and the reserved name cannot use password login.
        await client.execute('INSERT IGNORE INTO admin (username, password) VALUES (?, ?)', [username, hash(randomBytes(48).toString('hex'))]);
        const [admins] = await client.execute('SELECT id, username FROM admin WHERE username=?', [username]);
        if (admins.length !== 1) throw new Error('Admin identity unavailable');
        const admin = { id: admins[0].id, username: admins[0].username };
        const accessToken = jwt.sign({ adminId: String(admin.id), type: 'admin', niu: 1, jti: randomBytes(8).toString('hex'), exp: Math.floor(expires / 1000) }, jwtSecret, { algorithm: 'HS256' });
        // Upstream admin_sessions.token is VARCHAR(255); keep identity bindings server-side.
        if (accessToken.length > 255) throw new Error('Admin token exceeds storage limit');
        await client.execute('INSERT INTO admin_sessions (admin_id, token, refresh_token, expires_at, user_agent, is_active) VALUES (?, ?, NULL, ?, ?, 1)', [admin.id, accessToken, new Date(expires), String(req.headers['user-agent'] || '').slice(0, 512)]);
        await client.execute('INSERT INTO niuren_sessions (token_hash, main_id, session_id) VALUES (?, ?, ?)', [hash(accessToken), identity.main_id, identity.session_id]);
        await client.commit();
        return res.json({ code: 200, data: { admin, tokens: { access_token: accessToken, expires_in: Math.max(0, Math.floor((expires - Date.now()) / 1000)) } } });
      } catch {
        if (client) await client.rollback().catch(() => {});
        return res.status(503).json({ code: 503, message: '暂时无法验证管理权限，请稍后重试。' });
      } finally { client?.release(); }
    });
  }
  return { mount, verifyAdmin };
}

module.exports = { createAdminBridge };
