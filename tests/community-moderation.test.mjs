import { describe, expect, it, vi } from 'vitest';
import { mkdtemp, writeFile, mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import clientModule from '../deploy/community/moderation-client.cjs';
import moderationModule from '../deploy/community/moderation.cjs';
const { configuration, signedBody, verdict, createClient, hash } = clientModule;
const { createModeration, imageKey, textParts } = moderationModule;
const env = { COMMUNITY_MODERATION_ENABLED: 'true', COMMUNITY_MODERATION_ACCESS_KEY_ID: 'test-id',
  COMMUNITY_MODERATION_ACCESS_KEY_SECRET: 'test-secret', COMMUNITY_URL: 'https://community.example.test' };
const clean = () => ({ riskLevel: 'none', labels: [{ label: 'nonLabel' }], requestId: 'request-test' });

// A deterministic SQL boundary model exercises service decisions and race outcomes.
// Real MySQL row-lock / SKIP LOCKED behavior still requires deployment integration checks.
async function fixture(options = {}) {
  const state = { post: { id: 7, user_id: 3, title: '游戏日常', content: '今天一起开黑', category_id: 1, type: 1, status: 2 },
    images: [], tags: [{ name: 'PUBG' }], media: [], jobs: [], published: 0, notified: false };
  const execute = vi.fn(async (sql, values = []) => {
    if (sql.startsWith('SELECT bp.post_id')) return [[]];
    if (sql.startsWith('SELECT id, user_id, title')) return [[state.post && { ...state.post }].filter(Boolean)];
    if (sql.startsWith('SELECT image_url')) return [structuredClone(state.images)];
    if (sql.startsWith('SELECT t.name')) return [structuredClone(state.tags)];
    if (sql.startsWith('SELECT media_key')) return [[state.media.find(m => m.media_key === values[0])].filter(Boolean)];
    if (sql.startsWith('SELECT * FROM niuren_moderation_jobs')) { const job = state.jobs.find(j => ['pending', 'retry', 'processing'].includes(j.state)); return [job ? [structuredClone(job)] : []]; }
    if (sql.startsWith('SELECT state,lease_token')) { const j = state.jobs.find(j => j.id === values[0]); return [[j && { ...j }].filter(Boolean)]; }
    if (sql.startsWith('SELECT state,content_hash') || sql.startsWith('SELECT state,attempts')) return [[state.jobs.at(-1)].filter(Boolean)];
    if (sql.startsWith('SELECT id FROM users')) return [[{ id: 22 }]];
    if (sql.startsWith('SELECT id FROM notifications')) return [state.notified ? [{ id: 1 }] : []];
    if (sql.startsWith('SELECT id FROM posts')) return [[{ id: 7 }]];
    if (sql.startsWith('SELECT id FROM audit')) return [[{ id: 1 }]];
    if (sql.startsWith('UPDATE posts SET status=0')) { state.post.status = 0; state.published++; }
    if (sql.startsWith('INSERT INTO niuren_moderation_jobs')) {
      const [post_id, revision, content_hash, policy_hash, jobState, result] = values;
      state.jobs.push({ id: state.jobs.length + 1, post_id, revision, content_hash, policy_hash, state: jobState, attempts: 0, result: result || null });
    }
    if (sql.startsWith("UPDATE niuren_moderation_jobs SET state='superseded'")) {
      for (const j of state.jobs) { j.state = 'superseded'; j.lease_token = null; }
    }
    if (sql.startsWith("UPDATE niuren_moderation_jobs SET state='processing'")) {
      const j = state.jobs.find(j => j.id === values[1]); j.state = 'processing'; j.attempts++; j.lease_token = values[0];
    }
    if (sql.startsWith('UPDATE niuren_moderation_jobs SET result=')) {
      const j = state.jobs.find(j => j.id === values[1]);
      if (!j || j.state !== 'processing' || j.lease_token !== values[2]) return [{ affectedRows: 0 }];
      j.result = values[0];
    }
    if (sql.startsWith('UPDATE niuren_moderation_jobs SET state=?')) {
      const j = state.jobs.find(j => j.id === values[3]); j.state = values[0]; j.result = values[1]; j.lease_token = null;
    }
    return [{ affectedRows: 1 }];
  });
  const db = { execute, beginTransaction: vi.fn(), commit: vi.fn(), rollback: vi.fn(), release: vi.fn() };
  const pool = { execute, getConnection: vi.fn(async () => db) };
  const client = { text: vi.fn(async () => clean()), image: vi.fn(async () => clean()) };
  const notifications = { TYPES: { MENTION: 8 }, createNotificationData: vi.fn(v => v), insertNotification: vi.fn(async () => { state.notified = true; }) };
  const mentions = { hasMentions: () => Boolean(options.mentions), extractMentionedUsers: () => [{ userId: 'user22' }, { userId: 'user22' }] };
  const settings = { ...env, ...options.env };
  const mod = createModeration({ pool, env: settings, client, notifications, mentions });
  await mod.enqueue(db, 7);
  return { state, db, pool, client, mod, notifications, env: settings };
}

describe('Alibaba moderation protocol', () => {
  it('uses the international Hong Kong services and requires dedicated server credentials', () => {
    expect(configuration(env)).toMatchObject({ region: 'cn-hongkong', endpoint: 'green-cip.cn-hongkong.aliyuncs.com',
      textService: 'ugc_moderation_byllm_global', imageService: 'postImageCheckByVL_global', autoPublish: true });
    expect(() => configuration({ COMMUNITY_MODERATION_ENABLED: 'true' })).toThrow('credentials');
    expect(configuration({}).enabled).toBe(false);
    expect(() => configuration({ ...env, COMMUNITY_MODERATION_ENDPOINT: 'attacker.test' })).toThrow('endpoint');
  });
  it('signs POST form parameters and changes the signature with body or nonce', () => {
    const cfg = configuration(env), now = new Date('2026-10-28T00:00:00Z');
    const body = signedBody(cfg, 'TextModerationPlus', cfg.textService, { content: '开黑 + 游戏' }, now, 'nonce');
    const params = new URLSearchParams(body);
    expect(params.get('SignatureMethod')).toBe('HMAC-SHA1');
    expect(params.get('Version')).toBe('2022-03-02');
    expect(params.get('ServiceParameters')).toBe('{"content":"开黑 + 游戏"}');
    expect(params.get('Timestamp')).toBe('2026-10-28T00:00:00Z');
    // Compared byte-for-byte against the official @alicloud/pop-core 1.8.0 RPC client.
    expect(params.get('Signature')).toBe('pKkJgG8BlsHX+wGJnUe4jUdS7VM=');
    expect(body).not.toContain('test-secret');
    expect(body).not.toBe(signedBody(cfg, 'TextModerationPlus', cfg.textService, { content: 'different' }, now, 'nonce'));
    expect(body).not.toBe(signedBody(cfg, 'TextModerationPlus', cfg.textService, { content: '开黑 + 游戏' }, now, 'other'));
  });
  it.each([{}, { Code: 500 }, { Code: 200, Data: { RiskLevel: 'none' } },
    { Code: 200, Data: { RiskLevel: 'none', Result: [] } }, { Code: 200, Data: { RiskLevel: 'pass', Result: [{ Label: 'nonLabel' }] } }])('fails closed on malformed result %j', body => {
    expect(() => verdict(body)).toThrow();
  });
  it('normalizes only documented result fields', () => {
    expect(verdict({ Code: 200, RequestId: 'r', Data: { RiskLevel: 'none', Result: [{ Label: 'nonLabel', Description: '无风险' }], Secret: 'omit' } }))
      .toEqual({ riskLevel: 'none', labels: [{ label: 'nonLabel', description: '无风险' }], requestId: 'r' });
  });
  it('sends credentials in a POST body, accepts clean output, redacts provider failures', async () => {
    const fetcher = vi.fn(async () => new Response(JSON.stringify({ Code: 200, Data: { RiskLevel: 'none', Result: [{ Label: 'nonLabel' }] } })));
    await createClient(configuration(env), fetcher).image('https://community.example.test/api/files/images/a.png', 'revision.image-0');
    const [url, options] = fetcher.mock.calls[0];
    expect(url).toBe('https://green-cip.cn-hongkong.aliyuncs.com/');
    expect(options.method).toBe('POST'); expect(options.redirect).toBe('error'); expect(options.signal).toBeDefined();
    expect(new URLSearchParams(options.body).get('Action')).toBe('ImageModeration');
    await expect(createClient(configuration(env), async () => { throw new Error('secret test-secret'); }).text('hello', 'id')).rejects.toThrow(/^provider_unavailable$/);
  });
  it('rejects external and ambiguous image URLs', () => {
    expect(imageKey('/api/files/images/one.jpg', env).key).toBe('images/one.jpg');
    for (const url of ['https://evil.test/api/files/images/a.jpg', '//127.0.0.1/a.jpg', '/api/files/images/../a.jpg',
      '/api/files/images/a.jpg?x=1', '/api/files/images/a.svg', '/api/files/videos/a.mp4']) expect(() => imageKey(url, env)).toThrow();
  });
  it('preserves long text, tags and image descriptions across overlapping chunks', () => {
    const parts = textParts({ post: { title: 'title', content: 'x'.repeat(4500) + 'TAIL' }, tags: [{ name: 'TAG' }], images: [{ description: 'DESC' }] });
    expect(parts.length).toBeGreaterThan(1);
    expect(parts.every(p => Array.from(p).length <= 1800)).toBe(true);
    expect(parts.at(-1)).toContain('TAIL'); expect(parts.at(-1)).toContain('TAG'); expect(parts.at(-1)).toContain('DESC');
    expect(parts[0].slice(-200)).toBe(parts[1].slice(0, 200));
  });
});

describe('Community moderation lifecycle', () => {
  it.each(['true', 'false'])('exempts committed direct bot publications from patrol with cloud moderation %s', async enabled => {
    const s = await fixture({ env: { COMMUNITY_MODERATION_ENABLED: enabled } });
    s.state.post.status = 0;
    s.db.execute.mockImplementationOnce(async () => [[{ post_id: 7 }]]);
    expect(await s.mod.isCurrentApproved(s.db, 7)).toBe(true);
    expect(s.client.text).not.toHaveBeenCalled();
    expect(s.state.jobs.some(job => job.state === 'approved')).toBe(false);
  });
  it('retains the ordinary audit fallback when cloud moderation is disabled', async () => {
    const s = await fixture({ env: { COMMUNITY_MODERATION_ENABLED: 'false' } });
    expect(await s.mod.isCurrentApproved(s.db, 7)).toBe(null);
  });
  it('queues and atomically publishes clean content with audit and deduplicated mention notifications', async () => {
    const s = await fixture({ mentions: true });
    await s.mod.tick();
    expect(s.state.post.status).toBe(0); expect(s.state.jobs[0].state).toBe('approved');
    expect(s.notifications.insertNotification).toHaveBeenCalledOnce();
    expect(s.db.execute.mock.calls.some(([sql]) => sql.includes('UPDATE audit SET status=1'))).toBe(true);
    expect(s.db.execute.mock.calls.some(([sql]) => sql.includes('FOR UPDATE SKIP LOCKED'))).toBe(true);
    await s.mod.tick(); expect(s.state.published).toBe(1);
  });
  it.each(['low', 'medium', 'high'])('keeps %s text private for manual review', async riskLevel => {
    const s = await fixture(); s.client.text.mockResolvedValue({ ...clean(), riskLevel }); await s.mod.tick();
    expect(s.state.post.status).toBe(2); expect(s.state.jobs[0].state).toBe('review'); expect(s.state.published).toBe(0);
  });
  it('checks every registered image and holds any risky image', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'community-moderation-test-'));
    try {
      const s = await fixture({ env: { COMMUNITY_MEDIA_DIR: root } });
      await mkdir(path.join(root, 'images'));
      for (const key of ['a.png', 'b.png']) {
        const bytes = Buffer.from('static png fixture ' + key); await writeFile(path.join(root, 'images', key), bytes);
        s.state.images.push({ image_url: '/api/files/images/' + key, description: null });
        s.state.media.push({ media_key: 'images/' + key, byte_size: bytes.length, sha256: hash(bytes), content_type: 'image/png', retired_at: null });
      }
      await s.mod.enqueue(s.db, 7);
      s.client.image.mockResolvedValueOnce(clean()).mockResolvedValueOnce({ ...clean(), riskLevel: 'medium' });
      await s.mod.tick(); expect(s.client.image).toHaveBeenCalledTimes(2);
      expect(s.state.post.status).toBe(2); expect(s.state.jobs.at(-1).state).toBe('review');
    } finally { await rm(root, { recursive: true, force: true }); }
  });
  it('does not call the provider for unregistered, animated or external images', async () => {
    const s = await fixture(); s.state.images.push({ image_url: 'https://evil.test/a.jpg', description: null });
    await s.mod.enqueue(s.db, 7); await s.mod.tick();
    expect(s.client.image).not.toHaveBeenCalled(); expect(s.client.text).not.toHaveBeenCalled(); expect(s.state.post.status).toBe(2);
  });
  it('reuses completed text and image checks when a later image request fails', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'community-moderation-retry-'));
    try {
      const s = await fixture({ env: { COMMUNITY_MEDIA_DIR: root } });
      await mkdir(path.join(root, 'images'));
      for (const key of ['a.png', 'b.png']) {
        const bytes = Buffer.from('static ' + key); await writeFile(path.join(root, 'images', key), bytes);
        s.state.images.push({ image_url: '/api/files/images/' + key, description: null });
        s.state.media.push({ media_key: 'images/' + key, byte_size: bytes.length, sha256: hash(bytes), content_type: 'image/png', retired_at: null });
      }
      await s.mod.enqueue(s.db, 7);
      s.client.image.mockResolvedValueOnce(clean()).mockRejectedValueOnce(new Error('timeout')).mockResolvedValueOnce(clean());
      await s.mod.tick(); expect(s.state.jobs.at(-1).state).toBe('retry');
      await s.mod.tick(); expect(s.state.post.status).toBe(0);
      expect(s.client.text).toHaveBeenCalledOnce(); expect(s.client.image).toHaveBeenCalledTimes(3);
    } finally { await rm(root, { recursive: true, force: true }); }
  });
  it.each(['image/gif', 'image/webp', 'image/png'])('keeps animated %s files for manual review', async contentType => {
    const root = await mkdtemp(path.join(tmpdir(), 'community-moderation-animation-'));
    try {
      const s = await fixture({ env: { COMMUNITY_MEDIA_DIR: root } });
      const key = 'animation.' + contentType.split('/')[1];
      const bytes = Buffer.from(contentType === 'image/png' ? 'acTL' : 'ANIM');
      await mkdir(path.join(root, 'images')); await writeFile(path.join(root, 'images', key), bytes);
      s.state.images.push({ image_url: '/api/files/images/' + key, description: null });
      s.state.media.push({ media_key: 'images/' + key, byte_size: bytes.length, sha256: hash(bytes), content_type: contentType, retired_at: null });
      await s.mod.enqueue(s.db, 7); await s.mod.tick();
      expect(s.state.post.status).toBe(2); expect(s.client.image).not.toHaveBeenCalled();
    } finally { await rm(root, { recursive: true, force: true }); }
  });
  it('retries provider failures at most three times and preserves manual review', async () => {
    const s = await fixture(); s.client.text.mockRejectedValue(new Error('timeout'));
    await s.mod.tick(); expect(s.state.jobs[0].state).toBe('retry');
    await s.mod.tick(); await s.mod.tick(); await s.mod.tick();
    expect(s.client.text).toHaveBeenCalledTimes(3); expect(s.state.jobs[0].state).toBe('review'); expect(s.state.post.status).toBe(2);
  });
  it('can collect a clean recommendation without publishing', async () => {
    const s = await fixture({ env: { COMMUNITY_MODERATION_AUTO_PUBLISH: 'false' } }); await s.mod.tick();
    expect(s.state.post.status).toBe(2); expect(JSON.parse(s.state.jobs[0].result).reason).toBe('clean');
  });
  it('supersedes a result if the author edits content while the API is running', async () => {
    const s = await fixture(); s.client.text.mockImplementation(async () => { s.state.post.title = 'changed'; return clean(); });
    await s.mod.tick(); expect(s.state.post.status).toBe(2); expect(s.state.jobs[0].state).toBe('superseded');
  });
  it('does not let an old in-flight job publish a newer submission', async () => {
    const s = await fixture(); s.client.text.mockImplementationOnce(async () => {
      s.state.post.content = 'new content'; await s.mod.enqueue(s.db, 7); return clean();
    });
    await s.mod.tick(); expect(s.state.post.status).toBe(2); expect(s.state.jobs.map(j => j.state)).toEqual(['superseded', 'pending']);
    await s.mod.tick(); expect(s.state.post.status).toBe(0);
  });
  it('does not auto publish after a human takes over an in-flight task', async () => {
    const s = await fixture(); s.client.text.mockImplementationOnce(async () => { await s.mod.cancel(7); return clean(); });
    await s.mod.tick(); expect(s.state.post.status).toBe(2); expect(s.state.jobs[0].state).toBe('superseded');
  });
  it('does not publish a post deleted during a provider call', async () => {
    const s = await fixture(); s.client.text.mockImplementationOnce(async () => { s.state.post = null; return clean(); });
    await s.mod.tick(); expect(s.state.published).toBe(0); expect(s.state.jobs[0].state).toBe('superseded');
  });
  it('allows a human to approve exactly once while machine review is running', async () => {
    const s = await fixture(); s.client.text.mockImplementationOnce(async () => {
      expect((await s.mod.approve(7, 10)).code).toBe(200); return clean();
    });
    await s.mod.tick(); expect(s.state.published).toBe(1); expect(s.state.jobs.at(-1).state).toBe('human_approved');
    expect((await s.mod.approve(7, 10)).code).toBe(409);
  });
  it('invalidates old approvals on a draft or resubmission, including local patrol exemptions', async () => {
    const s = await fixture(); await s.mod.tick(); expect(await s.mod.isCurrentApproved(s.db, 7)).toBe(true);
    s.state.post.title = 'edited'; expect(await s.mod.isCurrentApproved(s.db, 7)).toBe(false);
    s.state.post.status = 1; await s.mod.enqueue(s.db, 7);
    expect(s.state.jobs[0].state).toBe('superseded'); expect(s.state.jobs).toHaveLength(1);
  });
  it('does not call the API or queue when disabled, while preserving manual approval', async () => {
    const s = await fixture({ env: { COMMUNITY_MODERATION_ENABLED: 'false' } });
    await s.mod.tick(); expect(s.state.jobs).toHaveLength(0); expect(s.client.text).not.toHaveBeenCalled();
    expect((await s.mod.approve(7, 1)).code).toBe(200); expect(s.state.post.status).toBe(0);
  });
  it('does not auto-publish unsupported video or inline media', async () => {
    for (const change of [{ type: 2 }, { content: '<img src="https://external.test/image.png">' }]) {
      const s = await fixture(); Object.assign(s.state.post, change); await s.mod.enqueue(s.db, 7); await s.mod.tick();
      expect(s.state.post.status).toBe(2); expect(s.client.text).not.toHaveBeenCalled();
    }
  });
  it('rejects old policy jobs before spending any API calls', async () => {
    const s = await fixture(); s.state.jobs[0].policy_hash = 'old-policy'; await s.mod.tick();
    expect(s.state.jobs[0].state).toBe('superseded'); expect(s.client.text).not.toHaveBeenCalled();
  });
});
