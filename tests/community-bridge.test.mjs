import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import vm from 'node:vm';
import { describe, expect, it, vi } from 'vitest';
import adminBridgeModule from '../deploy/community/admin-bridge.cjs';

const code = readFileSync(new URL('../deploy/community/bridge.cjs', import.meta.url), 'utf8');
const state = 'a'.repeat(64);
function setup({ mapped = 7, active = true, replay = false, profileDone = false, civilityVersion = 0 } = {}) {
  const execute = vi.fn(async (sql) => {
    if (sql.includes('LEFT JOIN niuren_profile_setup')) return [mapped ? [{ user_id: mapped, completed_at: profileDone ? '2026-10-27' : null }] : []];
    if (sql.includes('INSERT INTO niuren_profile_setup')) profileDone = true;
    if (sql.includes('LEFT JOIN niuren_civility_ack')) return [mapped ? [{ user_id: mapped, version: civilityVersion || null, acknowledged_at: civilityVersion ? '2026-10-28' : null }] : []];
    if (sql.includes('INSERT INTO niuren_civility_ack')) civilityVersion = 1;
    if (sql.includes('INSERT INTO niuren_tickets') && replay) throw new Error('duplicate JTI');
    if (sql.includes('SELECT user_id FROM niuren_accounts')) return [[{ user_id: mapped }]];
    if (sql.includes('INSERT INTO users')) return [{ insertId: 8 }];
    if (sql.includes('SELECT is_active')) return [[{ is_active: 1 }]];
    if (sql.includes('SELECT main_id')) return [[{ main_id: 'account', session_id: 'session' }]];
    return [{}];
  });
  const client = { execute, beginTransaction: vi.fn(), commit: vi.fn(), rollback: vi.fn(), release: vi.fn() };
  const fetch = vi.fn(async () => ({ ok: true, json: async () => ({ active, expiresAt: new Date(Date.now() + 86400000).toISOString() }) }));
  const auth = { authenticateToken: vi.fn((req, res, next) => next()), optionalAuth: vi.fn((req, res, next) => next()) };
  const original = { ...auth };
  const claims = { sub: 'account', sid: 'session', state, jti: 'unique-ticket', exp: Math.floor(Date.now() / 1000) + 60 };
  const verify = vi.fn(() => claims);
  const ipLocation = { updateUserLocation: vi.fn(async () => false) };
  const bridgeModule = { exports: {} };
  vm.runInNewContext(code, {
    require: name => {
      if (name === 'node:crypto') return { ...createCrypto() };
      if (name === './niuren-admin-bridge.cjs') return adminBridgeModule;
      if (name === './utils/ipLocation') return ipLocation;
      if (name === 'jsonwebtoken') return { verify, sign: () => 'community-token' };
      if (name === './config/config') return { pool: { execute, getConnection: async () => client }, jwt: { secret: 'local-jwt' } };
      if (name === './middleware/auth') return auth;
      if (name === './utils/jwt') return { verifyToken: token => ({ userId: 7, ...(token === 'admin' ? { type: 'admin' } : {}) }), extractTokenFromHeader: req => req.headers.authorization?.slice(7) };
      throw new Error(`Unexpected module ${name}`);
    },
    process: { env: { NIUREN_SITE_URL: 'https://niu123.net', COMMUNITY_URL: 'https://community.niu123.net', COMMUNITY_SSO_SECRET: 's'.repeat(32), JWT_SECRET: 'j'.repeat(32), NODE_ENV: 'production' } },
    module: bridgeModule, URL, Buffer, Date, fetch, AbortSignal
  });
  const routes = new Map();
  const middleware = new Map();
  const register = method => (path, ...handlers) => { routes.set(`${method} ${path}`, handlers.at(-1)); middleware.set(`${method} ${path}`, handlers.slice(0, -1)); };
  bridgeModule.exports.mount({ get: register('GET'), post: register('POST'), use: register('USE') });
  const response = () => {
    const res = {};
    for (const key of ['status', 'json', 'send', 'cookie', 'clearCookie', 'redirect', 'set']) res[key] = vi.fn(() => res);
    return res;
  };
  return { bridge: bridgeModule.exports, routes, middleware, execute, client, response, fetch, auth, original, claims, verify, ipLocation };
}
import * as crypto from 'node:crypto';
function createCrypto() { return crypto; }
const callbackRequest = () => ({ query: { ticket: 'signed-ticket' }, headers: { cookie: `niu_sso_state=${state}` } });

describe('XiaoShiLiu adapter', () => {
  it('updates SSO location after committing and releasing the authentication transaction', async () => {
    const s = setup(); const req = { ...callbackRequest(), ip: '223.5.5.5' };
    s.ipLocation.updateUserLocation.mockImplementation(async (_pool, userId, request) => {
      expect(s.client.commit).toHaveBeenCalledOnce(); expect(s.client.release).toHaveBeenCalledOnce();
      expect(userId).toBe(7); expect(request).toBe(req); return true;
    });
    const res = s.response(); await s.routes.get('GET /api/niuren/callback')(req, res);
    expect(s.ipLocation.updateUserLocation).toHaveBeenCalledOnce(); expect(s.client.release).toHaveBeenCalledOnce();
    expect(res.redirect).toHaveBeenCalledWith(303, '/?niuren=1');
  });
  it('preserves a committed SSO login when optional IP lookup or update fails', async () => {
    const s = setup(); s.ipLocation.updateUserLocation.mockRejectedValue(new Error('optional lookup unavailable'));
    const res = s.response(); await s.routes.get('GET /api/niuren/callback')(callbackRequest(), res);
    expect(res.redirect).toHaveBeenCalledWith(303, '/?niuren=1'); expect(s.client.rollback).not.toHaveBeenCalled();
  });
  it('does not query visitor IP location for a replayed login', async () => {
    const s = setup({ replay: true }); await s.routes.get('GET /api/niuren/callback')(callbackRequest(), s.response());
    expect(s.ipLocation.updateUserLocation).not.toHaveBeenCalled();
  });
  it('does not accept an IP location supplied through ordinary profile edits', () => {
    const s = setup(); const req = { method: 'PUT', path: '/7', body: { nickname: 'nickname', location: '伪造属地' } };
    const next = vi.fn(); s.routes.get('USE /api/users')(req, s.response(), next);
    expect(req.body).toEqual({ nickname: 'nickname' }); expect(next).toHaveBeenCalledOnce();
  });
  it('protects setup state and completion with the community session middleware', () => {
    const s = setup();
    for (const method of ['GET', 'POST']) expect(s.middleware.get(`${method} /api/niuren/profile-setup`)).toEqual([s.auth.authenticateToken]);
  });
  it('remembers saving or skipping across subsequent account lookups', async () => {
    const s = setup(); const req = { user: { id: 7 }, body: { userId: 999 } };
    const initial = s.response();
    await s.routes.get('GET /api/niuren/profile-setup')(req, initial);
    expect(initial.json).toHaveBeenCalledWith({ code: 200, data: { needsSetup: true } });
    await s.routes.get('POST /api/niuren/profile-setup')(req, s.response());
    await s.routes.get('POST /api/niuren/profile-setup')(req, s.response());
    const subsequent = s.response();
    await s.routes.get('GET /api/niuren/profile-setup')(req, subsequent);
    expect(subsequent.json).toHaveBeenCalledWith({ code: 200, data: { needsSetup: false } });
    const writes = s.execute.mock.calls.filter(([sql]) => sql.includes('INSERT INTO niuren_profile_setup'));
    expect(writes).toHaveLength(2);
    expect(writes.every(([sql, params]) => sql.includes('ON DUPLICATE KEY') && params[0] === 7)).toBe(true);
    expect(s.execute.mock.calls.some(([sql]) => sql.includes('UPDATE users'))).toBe(false);
  });
  it.each(['GET', 'POST'])('rejects %s setup requests without a mapped community account', async method => {
    const s = setup({ mapped: null }); const res = s.response();
    await s.routes.get(`${method} /api/niuren/profile-setup`)({ user: { id: 9 } }, res);
    expect(res.status).toHaveBeenCalledWith(401);
    expect(s.execute.mock.calls.some(([sql]) => sql.includes('INSERT INTO niuren_profile_setup'))).toBe(false);
  });
  it.each(['GET', 'POST'])('reports a retryable failure when %s setup storage is unavailable', async method => {
    const s = setup(); const res = s.response(); s.execute.mockRejectedValueOnce(new Error('database unavailable'));
    await s.routes.get(`${method} /api/niuren/profile-setup`)({ user: { id: 7 } }, res);
    expect(res.status).toHaveBeenCalledWith(503);
  });
  it('protects civility state and acknowledgement with the community session middleware', () => {
    const s = setup();
    for (const method of ['GET', 'POST']) expect(s.middleware.get(`${method} /api/niuren/civility`)).toEqual([s.auth.authenticateToken]);
  });
  it('requires acknowledgement and ignores client-supplied versions', async () => {
    const s = setup(); const req = { user: { id: 7 }, body: { version: 0 } };
    const initial = s.response();
    await s.routes.get('GET /api/niuren/civility')(req, initial);
    expect(initial.json).toHaveBeenCalledWith({ code: 200, data: {
      currentVersion: 1, acknowledgedVersion: 0, acknowledgedAt: null, needsAck: true
    } });
    await s.routes.get('POST /api/niuren/civility')(req, s.response());
    const write = s.execute.mock.calls.find(([sql]) => sql.includes('INSERT INTO niuren_civility_ack'));
    expect(write[1]).toEqual([7, 1]);
    const subsequent = s.response();
    await s.routes.get('GET /api/niuren/civility')(req, subsequent);
    expect(subsequent.json).toHaveBeenCalledWith({ code: 200, data: {
      currentVersion: 1, acknowledgedVersion: 1, acknowledgedAt: '2026-10-28', needsAck: false
    } });
  });
  it.each(['GET', 'POST'])('rejects %s civility requests without a mapped community account', async method => {
    const s = setup({ mapped: null }); const res = s.response();
    await s.routes.get(`${method} /api/niuren/civility`)({ user: { id: 9 }, body: { version: 99 } }, res);
    expect(res.status).toHaveBeenCalledWith(401);
    expect(s.execute.mock.calls.some(([sql]) => sql.includes('INSERT INTO niuren_civility_ack'))).toBe(false);
  });
  it.each(['GET', 'POST'])('reports a retryable failure when %s civility storage is unavailable', async method => {
    const s = setup(); const res = s.response(); s.execute.mockRejectedValueOnce(new Error('database unavailable'));
    await s.routes.get(`${method} /api/niuren/civility`)({ user: { id: 7 } }, res);
    expect(res.status).toHaveBeenCalledWith(503);
  });
  it('binds the callback to the initiating browser before any database writes', async () => {
    const s = setup(); const res = s.response();
    await s.routes.get('GET /api/niuren/callback')({ query: { ticket: 'signed-ticket' }, headers: {} }, res);
    expect(res.status).toHaveBeenCalledWith(401);
    expect(s.execute).not.toHaveBeenCalled();
  });
  it('rejects invalid or expired signatures before any database writes', async () => {
    const s = setup(); s.verify.mockImplementation(() => { throw new Error('invalid signature'); });
    const res = s.response();
    await s.routes.get('GET /api/niuren/callback')(callbackRequest(), res);
    expect(res.status).toHaveBeenCalledWith(401); expect(s.execute).not.toHaveBeenCalled();
  });
  it('rejects a revoked main session during login', async () => {
    const s = setup({ active: false }); const res = s.response();
    await s.routes.get('GET /api/niuren/callback')(callbackRequest(), res);
    expect(res.status).toHaveBeenCalledWith(401); expect(s.execute).not.toHaveBeenCalled();
  });
  it('creates an identity without copying email or passwords', async () => {
    const s = setup({ mapped: null }); const res = s.response();
    await s.routes.get('GET /api/niuren/callback')(callbackRequest(), res);
    const insert = s.execute.mock.calls.find(([sql]) => sql.includes('INSERT INTO users'));
    expect(insert[0]).toContain('NULL, NULL');
    expect(insert[1][0]).toBe(`niu_${createHash('sha256').update('account').digest('hex').slice(0, 40)}`);
    expect(s.client.commit).toHaveBeenCalledOnce();
    expect(res.redirect).toHaveBeenCalledWith(303, '/?niuren=1');
    expect(res.cookie.mock.calls[0][2]).toMatchObject({ httpOnly: true, secure: true, sameSite: 'lax', maxAge: 60000 });
  });
  it('reuses the mapping on repeat login without creating another community user', async () => {
    const s = setup();
    await s.routes.get('GET /api/niuren/callback')(callbackRequest(), s.response());
    expect(s.execute.mock.calls.some(([sql]) => sql.includes('INSERT INTO users'))).toBe(false);
    expect(s.client.commit).toHaveBeenCalledOnce();
  });
  it('rolls back a replay before creating a session', async () => {
    const s = setup({ replay: true }); const res = s.response();
    await s.routes.get('GET /api/niuren/callback')(callbackRequest(), res);
    expect(s.client.rollback).toHaveBeenCalledOnce();
    expect(s.client.commit).not.toHaveBeenCalled();
    expect(s.execute.mock.calls.some(([sql]) => sql.includes('INSERT INTO user_sessions'))).toBe(false);
    expect(res.status).toHaveBeenCalledWith(401);
  });
  it.each([false, 'outage'])('rejects protected operations when main session is %s', async state => {
    const s = setup({ active: false }); s.bridge.installAuth();
    if (state === 'outage') s.fetch.mockRejectedValue(new Error('timeout'));
    const res = s.response(); const next = vi.fn();
    await s.auth.authenticateToken({ headers: { authorization: 'Bearer community-token' } }, res, next);
    expect(res.status).toHaveBeenCalledWith(401);
    expect(s.original.authenticateToken).not.toHaveBeenCalled();
    expect(next).not.toHaveBeenCalled();
  });
  it('keeps public reads anonymous after the main session expires', async () => {
    const s = setup({ active: false }); s.bridge.installAuth();
    const req = { headers: { authorization: 'Bearer community-token' } }; const next = vi.fn();
    await s.auth.optionalAuth(req, s.response(), next);
    expect(req.user).toBeNull(); expect(req.headers.authorization).toBeUndefined(); expect(next).toHaveBeenCalledOnce();
  });
  it('preserves the separate admin authorization path', async () => {
    const s = setup(); s.bridge.installAuth(); const next = vi.fn();
    await s.auth.authenticateToken({ headers: { authorization: 'Bearer admin' } }, s.response(), next);
    expect(s.original.authenticateToken).toHaveBeenCalledOnce(); expect(s.fetch).not.toHaveBeenCalled();
  });
  it('blocks local registration, refresh and password changes', () => {
    const s = setup();
    for (const path of ['/login', '/register', '/refresh', '/reset-password', '/bind-email']) {
      const next = vi.fn(); const res = s.response();
      s.routes.get('USE /api/auth')({ path }, res, next);
      expect(res.status).toHaveBeenCalledWith(403); expect(next).not.toHaveBeenCalled();
    }
  });
  it('forces public post submissions into review and preserves drafts', () => {
    const s = setup(); const next = vi.fn();
    for (const status of [0, '0', 2, 3, undefined]) {
      const req = { method: 'POST', body: { status, type: 1 } };
      s.routes.get('USE /api/posts')(req, s.response(), next);
      expect(req.body.status).toBe(2);
    }
    const draft = { method: 'PUT', body: { status: 1, type: 1 } };
    s.routes.get('USE /api/posts')(draft, s.response(), next);
    expect(draft.body.status).toBe(1);
  });
  it('keeps video submissions closed until explicitly enabled', () => {
    const s = setup(); const res = s.response(); const next = vi.fn();
    s.routes.get('USE /api/upload/video')({}, res, next);
    expect(res.status).toHaveBeenCalledWith(403); expect(next).not.toHaveBeenCalled();
  });
});
