import { describe, expect, it, vi } from 'vitest';
import { createHash, createHmac } from 'node:crypto';
import adminModule from '../deploy/community/admin-bridge.cjs';

function setup({ allowed = 'main-id', active = true, mapped = true, expires = Date.now() + 7200000 } = {}) {
  let allowlist = allowed;
  const execute = vi.fn(async sql => {
    if (sql.startsWith('SELECT')) return [mapped ? [{ main_id: 'main-id', session_id: 'main-session' }] : []];
    return [{}];
  });
  const client = { beginTransaction: vi.fn(), commit: vi.fn(), rollback: vi.fn().mockResolvedValue(), release: vi.fn(), execute: vi.fn(async sql => sql.startsWith('SELECT') ? [[{ id: 12, username: 'niu_sso_fixture' }]] : [{}]) };
  const pool = { execute, getConnection: vi.fn(async () => client) };
  const mainSession = vi.fn(async () => ({ active, expiresAt: new Date(expires).toISOString() }));
  const jwt = { sign: vi.fn((payload, secret) => {
    const data = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url') + '.' + Buffer.from(JSON.stringify({ ...payload, iat: Math.floor(Date.now() / 1000) })).toString('base64url');
    return data + '.' + createHmac('sha256', secret).update(data).digest('base64url');
  }) };
  const bridge = adminModule.createAdminBridge({ pool, jwt, jwtSecret: 's'.repeat(32), community: 'https://xns.niu123.net', mainSession, allowedIds: () => allowlist });
  const routes = new Map(), middleware = new Map();
  bridge.mount({ use: (p, fn) => routes.set(p, fn), post: (p, auth, handler) => { routes.set(p, handler); middleware.set(p, auth); } }, 'community-auth-middleware');
  const response = () => { const res = {}; for (const key of ['status', 'json']) res[key] = vi.fn(() => res); return res; };
  const req = { user: { id: 7 }, headers: { authorization: 'Bearer ordinary-user-token', origin: 'https://xns.niu123.net' }, body: { email: 'ignored@example.invalid', main_id: 'attacker-selected-id' } };
  return { bridge, execute, client, pool, mainSession, jwt, routes, middleware, response, req, setAllowed: value => { allowlist = value; } };
}
const endpoint = '/api/niuren/admin-session';

describe('Community admin bridge', () => {
  it('requires ordinary community authentication before granting admin access', () => {
    const s = setup(); expect(s.middleware.get(endpoint)).toBe('community-auth-middleware');
  });
  it.each(['', 'other-account', 'main-id@example.invalid'])('denies an account outside the immutable-ID allowlist (%s)', async allowed => {
    const s = setup({ allowed }); const res = s.response();
    await s.routes.get(endpoint)(s.req, res);
    expect(res.status).toHaveBeenCalledWith(403);
    expect(s.pool.getConnection).not.toHaveBeenCalled();
    expect(s.mainSession).not.toHaveBeenCalled();
  });
  it('binds the ordinary token to its mapped user and ignores client-selected identities', async () => {
    const s = setup(); await s.routes.get(endpoint)(s.req, s.response());
    expect(s.execute.mock.calls[0][0]).toContain('a.user_id=?');
    expect(s.execute.mock.calls[0][1]).toEqual([createHash('sha256').update('ordinary-user-token').digest('hex'), 7]);
    expect(s.mainSession).toHaveBeenCalledWith('main-id', 'main-session');
  });
  it.each([{ mapped: false }, { active: false }, { expires: Date.now() - 1000 }])('does not create admin records for invalid sessions %j', async options => {
    const s = setup(options); const res = s.response(); await s.routes.get(endpoint)(s.req, res);
    expect(res.status).toHaveBeenCalledWith(options.mapped === false ? 403 : 401);
    expect(s.pool.getConnection).not.toHaveBeenCalled();
  });
  it('rejects unexpected origins and existing admin tokens at the conversion endpoint', async () => {
    const s = setup();
    for (const req of [{ ...s.req, headers: { ...s.req.headers, origin: 'https://evil.example' } }, { ...s.req, user: { id: 12, type: 'admin' } }, { ...s.req, user: null }]) {
      const res = s.response(); await s.routes.get(endpoint)(req, res); expect(res.status).toHaveBeenCalledWith(403);
    }
    expect(s.pool.getConnection).not.toHaveBeenCalled();
  });
  it('issues a compact token and stores both admin session and main-session binding atomically', async () => {
    const s = setup(); const res = s.response(); await s.routes.get(endpoint)(s.req, res);
    const result = res.json.mock.calls[0][0];
    expect(result.code).toBe(200);
    expect(result.data.tokens.access_token.length).toBeLessThanOrEqual(255);
    expect(result.data.tokens).not.toHaveProperty('refresh_token');
    expect(result.data.tokens.expires_in).toBeLessThanOrEqual(3600);
    expect(s.jwt.sign.mock.calls[0][0]).toMatchObject({ type: 'admin', adminId: '12', niu: 1 });
    expect(s.jwt.sign.mock.calls[0][0]).not.toHaveProperty('main_id');
    expect(s.client.execute.mock.calls.some(([sql]) => sql.includes('NULL') && sql.includes('admin_sessions'))).toBe(true);
    expect(s.client.execute.mock.calls.find(([sql]) => sql.includes('INSERT INTO niuren_sessions'))[1].slice(1)).toEqual(['main-id', 'main-session']);
    expect(s.client.commit).toHaveBeenCalledOnce(); expect(s.client.rollback).not.toHaveBeenCalled(); expect(s.client.release).toHaveBeenCalledOnce();
    expect(JSON.stringify(result)).not.toContain('password');
  });
  it('limits delegated expiry to the original main-site session', async () => {
    const expires = Date.now() + 60000; const s = setup({ expires }); await s.routes.get(endpoint)(s.req, s.response());
    expect(s.jwt.sign.mock.calls[0][0].exp).toBe(Math.floor(expires / 1000));
  });
  it('rolls back if the session cannot be written', async () => {
    const s = setup(); s.client.execute.mockRejectedValueOnce(new Error('database unavailable'));
    const res = s.response(); await s.routes.get(endpoint)(s.req, res);
    expect(res.status).toHaveBeenCalledWith(503); expect(s.client.rollback).toHaveBeenCalledOnce(); expect(s.client.commit).not.toHaveBeenCalled(); expect(s.client.release).toHaveBeenCalledOnce();
  });
  it('rechecks main login and the current allowlist on every delegated admin request', async () => {
    const s = setup(); const decoded = { type: 'admin', niu: 1 };
    expect(await s.bridge.verifyAdmin(decoded, 'delegated-token')).toBe(true);
    s.setAllowed(''); expect(await s.bridge.verifyAdmin(decoded, 'delegated-token')).toBe(false);
    s.setAllowed('main-id'); s.mainSession.mockResolvedValue({ active: false });
    expect(await s.bridge.verifyAdmin(decoded, 'delegated-token')).toBe(false);
  });
  it('does not accept a delegated token without a server-side binding', async () => {
    const s = setup({ mapped: false }); expect(await s.bridge.verifyAdmin({ type: 'admin', niu: 1 }, 'unbound-token')).toBe(false);
  });
  it('preserves emergency admin auth but rejects password sessions for reserved SSO identities', async () => {
    const s = setup(); expect(await s.bridge.verifyAdmin({ type: 'admin', username: 'niuren-admin' }, 'legacy-token')).toBe(true);
    expect(await s.bridge.verifyAdmin({ type: 'admin', username: 'niu_sso_someone' }, 'bad-token')).toBe(false);
    const next = vi.fn(); const res = s.response(); s.routes.get('/api/auth/admin/login')({ body: { username: 'niu_sso_someone' } }, res, next);
    expect(res.status).toHaveBeenCalledWith(403); expect(next).not.toHaveBeenCalled();
  });
});
