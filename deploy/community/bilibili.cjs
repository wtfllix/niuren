// SPDX-License-Identifier: AGPL-3.0-or-later
// Metadata only: never fetch caller-controlled hosts or download video files.
const BVID = /^BV[0-9A-Za-z]{10}$/;
function parseVideo(input) {
  if (typeof input !== 'string' || input.length > 1000) throw new Error('请填写 B 站视频链接或 BV 号');
  input = input.trim();
  if (BVID.test(input)) return { bvid: input, page: 1 };
  let url;
  try { url = new URL(input); } catch { throw new Error('请填写完整的 B 站视频链接或 BV 号'); }
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.port) throw new Error('视频链接无效');
  if (url.hostname === 'b23.tv' && /^\/[a-zA-Z0-9]{1,32}\/?$/.test(url.pathname)) return { short: 'https://b23.tv' + url.pathname };
  const match = url.pathname.match(/^\/video\/(BV[0-9A-Za-z]{10})\/?$/);
  if (!['www.bilibili.com', 'bilibili.com', 'm.bilibili.com'].includes(url.hostname) || !match) throw new Error('仅支持 B 站 BV 视频链接和 b23.tv 短链');
  const page = Number(url.searchParams.get('p') || 1);
  if (!Number.isSafeInteger(page) || page < 1 || page > 10000) throw new Error('视频分 P 无效');
  return { bvid: match[1], page };
}
function canonical({ bvid, page = 1 }) { return `https://www.bilibili.com/video/${bvid}/${page > 1 ? '?p=' + page : ''}`; }
function createVideoService({ fetchImpl = fetch, now = Date.now } = {}) {
  const cache = new Map(), pending = new Map();
  const headers = { 'User-Agent': 'Mozilla/5.0', Referer: 'https://www.bilibili.com/' };
  async function request(url) {
    return fetchImpl(url, { headers, redirect: 'manual', signal: AbortSignal.timeout(6000) });
  }
  async function resolve(input) {
    let video = parseVideo(input);
    for (let i = 0; video.short && i < 3; i++) {
      const response = await request(video.short);
      const location = response.headers.get('location');
      await response.body?.cancel();
      if (![301,302,303,307,308].includes(response.status) || !location) throw new Error('无法解析 B 站短链');
      // Validate every redirect before following it; the next request is always to b23.tv.
      video = parseVideo(new URL(location, video.short).href);
    }
    if (!video.bvid) throw new Error('B 站短链跳转过多');
    const response = await request('https://api.bilibili.com/x/web-interface/view?bvid=' + video.bvid);
    if (!response.ok || !response.body) throw new Error('暂时无法读取视频信息');
    const reader = response.body.getReader();
    const chunks = []; let size = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.length;
        if (size > 512 * 1024) throw new Error('视频信息过大');
        chunks.push(Buffer.from(value));
      }
    } finally { await reader.cancel(); }
    const result = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (result.code !== 0 || result.data?.bvid !== video.bvid || typeof result.data?.title !== 'string') throw new Error('视频不存在或暂时不可访问');
    let cover = '';
    try {
      const url = new URL(result.data.pic);
      if (['https:', 'http:'].includes(url.protocol) && !url.username && !url.password && !url.port &&
        ['hdslb.com','biliimg.com'].some(host => url.hostname.endsWith('.' + host))) {
        url.protocol = 'https:'; cover = url.href;
      }
    } catch { /* A missing cover must not hide the video link. */ }
    return { bvid: video.bvid, page: video.page, url: canonical(video), title: result.data.title.slice(0,300), cover,
      author: typeof result.data.owner?.name === 'string' ? result.data.owner.name.slice(0,100) : '' };
  }
  async function get(input) {
    const video = parseVideo(input), key = video.short || canonical(video);
    const existing = cache.get(key);
    if (existing && existing.until > now()) return existing.value;
    if (pending.has(key)) return pending.get(key);
    if (pending.size >= 4) throw new Error('视频信息读取繁忙，请稍后重试');
    const promise = resolve(key).then(value => {
      if (cache.size >= 256) cache.delete(cache.keys().next().value);
      cache.set(key, { value, until: now() + 15 * 60 * 1000 });
      return value;
    }).finally(() => pending.delete(key));
    pending.set(key,promise); return promise;
  }
  return { get };
}
function mount(app, limiter) {
  const service = createVideoService();
  app.get('/api/bilibili/video', limiter, async (req,res) => {
    try { parseVideo(req.query.input); } catch (error) { return res.status(400).json({code:400,message:error.message}); }
    try { res.json({code:200,data:await service.get(req.query.input)}); }
    catch { res.status(502).json({code:502,message:'暂时无法读取 B 站视频，可稍后重试或直接前往 B 站'}); }
  });
}
module.exports = { parseVideo, canonical, createVideoService, mount };
