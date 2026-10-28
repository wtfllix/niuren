import { describe, expect, it, vi } from 'vitest';
import ipModule from '../deploy/community/ip-location.cjs';
const { createIpLocation, getRealIP, publicIP } = ipModule;
const env = { IP_LOCATION_ENABLED: 'true', IP_LOCATION_API: 'https://opendata.baidu.com/api.php' };
const response = (location = '浙江省杭州市 阿里云') => new Response(JSON.stringify({ status: '0', data: [{ location }] }));

describe('Community Baidu IP location', () => {
  it('uses the working upstream request format and returns only the province', async () => {
    const fetchImpl = vi.fn(async () => response()); const service = createIpLocation({ env, fetchImpl });
    expect(await service.getIPLocation('223.5.5.5')).toBe('浙江');
    const [url, options] = fetchImpl.mock.calls[0];
    expect(url.origin + url.pathname).toBe(env.IP_LOCATION_API);
    expect(Object.fromEntries(url.searchParams)).toEqual({ query: '223.5.5.5', co: '', resource_id: '6006', oe: 'utf8' });
    expect(options.redirect).toBe('error'); expect(options.signal).toBeDefined();
  });
  it('preserves overseas country results', async () => {
    const service = createIpLocation({ env, fetchImpl: async () => response('美国') });
    expect(await service.getIPLocation('8.8.8.8')).toBe('美国');
  });
  it('normalizes mapped IPv4 and does not trust arbitrary forwarded headers', () => {
    expect(getRealIP({ ip: '::ffff:223.5.5.5', headers: { 'x-forwarded-for': '8.8.8.8' } })).toBe('223.5.5.5');
    expect(getRealIP({ headers: { 'x-forwarded-for': '8.8.8.8' }, socket: { remoteAddress: '10.0.0.1' } })).toBe('10.0.0.1');
    expect(getRealIP({ headers: { 'x-real-ip': '8.8.8.8' } })).toBe('');
    expect(publicIP('172.64.0.1')).toBe('172.64.0.1');
  });
  it.each(['', 'invalid', '8.8.8.8, 223.5.5.5', '127.0.0.1', '10.0.0.1', '172.16.0.1', '192.168.1.1', '169.254.1.1',
    '100.64.0.1', '::', '::1', '::ffff:127.0.0.1', '::ffff:7f00:1', 'fe80::1', 'fc00::1', '2001:db8::1'])('does not send private/reserved or invalid IP %s', async ip => {
    const fetchImpl = vi.fn(); const service = createIpLocation({ env, fetchImpl });
    expect(await service.getIPLocation(ip)).toBe(''); expect(fetchImpl).not.toHaveBeenCalled();
  });
  it('remains completely offline when disabled', async () => {
    const fetchImpl = vi.fn(); const service = createIpLocation({ env: {}, fetchImpl });
    expect(await service.getIPLocation('8.8.8.8')).toBe(''); expect(fetchImpl).not.toHaveBeenCalled();
  });
  it.each([
    async () => { throw new Error('timeout'); },
    async () => new Response('unavailable', { status: 503 }),
    async () => new Response('<html>verification required</html>'),
    async () => new Response(JSON.stringify({ status: 1, data: [] })),
    async () => new Response(JSON.stringify({ status: '0', data: [] })),
    async () => new Response(JSON.stringify({ status: '0', data: [{ location: '<invalid>' }] }))
  ])('preserves existing location on a failed, empty or malformed response', async fetchImpl => {
    const service = createIpLocation({ env, fetchImpl }); const pool = { execute: vi.fn() };
    expect(await service.updateUserLocation(pool, 7, { ip: '2400:3200::1' })).toBe(false);
    expect(pool.execute).not.toHaveBeenCalled();
  });
  it('updates only the authenticated user after a successful lookup', async () => {
    const service = createIpLocation({ env, fetchImpl: async () => response() }); const pool = { execute: vi.fn() };
    expect(await service.updateUserLocation(pool, 7, { ip: '223.5.5.5', body: { userId: 999, location: '伪造属地' } })).toBe(true);
    expect(pool.execute).toHaveBeenCalledWith('UPDATE users SET location=? WHERE id=? AND is_active=1', ['浙江', 7]);
  });
  it('does not propagate optional database write errors', async () => {
    const service = createIpLocation({ env, fetchImpl: async () => response() });
    expect(await service.updateUserLocation({ execute: async () => { throw new Error('database unavailable'); } }, 7, { ip: '223.5.5.5' })).toBe(false);
  });
  it('coalesces concurrent requests and expires cached location results', async () => {
    let time = 0; const fetchImpl = vi.fn(async () => response()); const service = createIpLocation({ env, fetchImpl, now: () => time });
    expect(await Promise.all([service.getIPLocation('223.5.5.5'), service.getIPLocation('223.5.5.5')])).toEqual(['浙江', '浙江']);
    expect(fetchImpl).toHaveBeenCalledOnce();
    time = 600001; await service.getIPLocation('223.5.5.5'); expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
  it('requires the chosen HTTPS provider instead of silently sending visitor IPs elsewhere', () => {
    expect(() => createIpLocation({ env: { ...env, IP_LOCATION_API: 'http://opendata.baidu.com/api.php' } })).toThrow();
    expect(() => createIpLocation({ env: { ...env, IP_LOCATION_API: 'https://other.example/api.php' } })).toThrow();
  });
});
