// SPDX-License-Identifier: AGPL-3.0-or-later
// Optional Baidu opendata lookup. Raw visitor IPs are not persisted or logged here.
const { isIP, BlockList } = require('node:net');
const IP_LOCATION_PROVIDER_ENDPOINT = 'https://opendata.baidu.com/api.php';
const privateRanges = new BlockList();
for (const [ip, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8],
  ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.168.0.0', 16], ['192.0.0.0', 24],
  ['192.0.2.0', 24], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4]]) privateRanges.addSubnet(ip, bits, 'ipv4');
for (const [ip, bits] of [['::', 128], ['::1', 128], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8], ['2001:db8::', 32]]) privateRanges.addSubnet(ip, bits, 'ipv6');
const regions = ['北京', '天津', '上海', '重庆', '河北', '山西', '辽宁', '吉林', '黑龙江', '江苏', '浙江', '安徽',
  '福建', '江西', '山东', '河南', '湖北', '湖南', '广东', '海南', '四川', '贵州', '云南', '陕西', '甘肃',
  '青海', '台湾', '内蒙古', '广西', '西藏', '宁夏', '新疆', '香港', '澳门'];

function normalizeIP(value) {
  if (typeof value !== 'string') return '';
  let ip = value.trim();
  if (ip.toLowerCase().startsWith('::ffff:') && isIP(ip.slice(7)) === 4) ip = ip.slice(7);
  return isIP(ip) ? ip : '';
}
function publicIP(value) {
  const ip = normalizeIP(value);
  const version = isIP(ip);
  return ip && !privateRanges.check(ip, version === 4 ? 'ipv4' : 'ipv6') ? ip : '';
}
function extractRegion(location) {
  if (typeof location !== 'string') return '';
  const text = location.trim();
  if (!text || text.length > 200 || /[\u0000-\u001f<>]/.test(text)) return '';
  const region = regions.find(name => text.startsWith(name)) || text.split(/\s+/)[0];
  return ['未知', '本地', '局域网', '保留地址'].includes(region) || region.length > 100 ? '' : region;
}
function getRealIP(req) {
  // Express trust proxy=1 uses the address supplied by the private frontend proxy.
  // Never take the leftmost arbitrary X-Forwarded-For or X-Real-IP header ourselves.
  return normalizeIP(req.ip || req.socket?.remoteAddress || '');
}

function createIpLocation({ env = process.env, fetchImpl = fetch, now = Date.now } = {}) {
  const enabled = env.IP_LOCATION_ENABLED === 'true';
  const endpoint = env.IP_LOCATION_API || '';
  const configuredTimeout = Number(env.IP_LOCATION_TIMEOUT || 2000);
  const timeout = Number.isFinite(configuredTimeout) ? Math.max(250, Math.min(5000, configuredTimeout)) : 2000;
  if (enabled && endpoint !== IP_LOCATION_PROVIDER_ENDPOINT) throw new Error('IP location requires the Baidu HTTPS endpoint');
  const cache = new Map();
  async function query(ip) {
    try {
      const url = new URL(endpoint);
      url.search = new URLSearchParams({ query: ip, co: '', resource_id: '6006', oe: 'utf8' }).toString();
      const response = await fetchImpl(url, { redirect: 'error', signal: AbortSignal.timeout(timeout) });
      if (!response.ok) return '';
      let bytes = 0; const chunks = [];
      for await (const chunk of response.body) {
        bytes += chunk.length;
        if (bytes > 32768) return '';
        chunks.push(Buffer.from(chunk));
      }
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      if (String(body.status) !== '0' || !Array.isArray(body.data)) return '';
      return extractRegion(body.data[0]?.location);
    } catch { return ''; }
  }
  async function getIPLocation(value) {
    if (!enabled) return '';
    const ip = publicIP(value);
    if (!ip) return '';
    const existing = cache.get(ip);
    if (existing && existing.expires > now()) return existing.promise;
    if (cache.size >= 1000) cache.delete(cache.keys().next().value);
    const entry = { expires: now() + timeout, promise: null };
    entry.promise = query(ip).then(region => { entry.expires = now() + (region ? 600000 : 30000); return region; });
    cache.set(ip, entry);
    return entry.promise;
  }
  async function updateUserLocation(pool, userId, req) {
    try {
      const region = await getIPLocation(getRealIP(req));
      if (!region) return false;
      await pool.execute('UPDATE users SET location=? WHERE id=? AND is_active=1', [region, userId]);
      return true;
    } catch { return false; } // Optional lookup/storage must never turn successful SSO into a failure.
  }
  return { getIPLocation, getRealIP, updateUserLocation };
}
module.exports = { createIpLocation, getRealIP, normalizeIP, publicIP, extractRegion };
