// SPDX-License-Identifier: AGPL-3.0-or-later
// Green 2022-03-02 RPC API; credentials never appear in a URL or diagnostics.
const { createHash, createHmac, randomUUID } = require('node:crypto');
const encode = value => encodeURIComponent(value).replace(/[!'()*]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase());
const hash = value => createHash('sha256').update(value).digest('hex');

function configuration(env = process.env) {
  const enabled = env.COMMUNITY_MODERATION_ENABLED === 'true';
  const region = env.COMMUNITY_MODERATION_REGION || 'cn-hongkong';
  const endpoint = env.COMMUNITY_MODERATION_ENDPOINT || `green-cip.${region}.aliyuncs.com`;
  // Only Alibaba HTTPS endpoints, never a user-controlled URL or proxy.
  if (!/^[a-z0-9-]+$/.test(region) || endpoint !== `green-cip.${region}.aliyuncs.com`) throw new Error('Invalid moderation endpoint');
  const textService = env.COMMUNITY_MODERATION_TEXT_SERVICE || 'ugc_moderation_byllm_global';
  const imageService = env.COMMUNITY_MODERATION_IMAGE_SERVICE || 'postImageCheckByVL_global';
  if (![textService, imageService].every(s => /^[a-zA-Z0-9_]+$/.test(s))) throw new Error('Invalid moderation service');
  const accessKeyId = env.COMMUNITY_MODERATION_ACCESS_KEY_ID || '';
  const accessKeySecret = env.COMMUNITY_MODERATION_ACCESS_KEY_SECRET || '';
  if (enabled && (!accessKeyId || !accessKeySecret)) throw new Error('Moderation credentials required');
  const autoPublish = env.COMMUNITY_MODERATION_AUTO_PUBLISH !== 'false';
  const policyHash = hash(JSON.stringify([endpoint, textService, imageService, autoPublish, env.COMMUNITY_MODERATION_POLICY_VERSION || '1']));
  return { enabled, region, endpoint, textService, imageService, accessKeyId, accessKeySecret,
    securityToken: env.COMMUNITY_MODERATION_SECURITY_TOKEN || '', autoPublish, policyHash };
}

function signedBody(config, action, service, parameters, now = new Date(), nonce = randomUUID()) {
  const params = { AccessKeyId: config.accessKeyId, Action: action, Format: 'JSON', RegionId: config.region,
    Version: '2022-03-02', SignatureMethod: 'HMAC-SHA1', SignatureVersion: '1.0', SignatureNonce: nonce,
    Timestamp: now.toISOString().replace(/\.\d{3}Z$/, 'Z'), Service: service, ServiceParameters: JSON.stringify(parameters) };
  if (config.securityToken) params.SecurityToken = config.securityToken;
  const canonical = Object.keys(params).sort().map(k => `${encode(k)}=${encode(params[k])}`).join('&');
  const signature = createHmac('sha1', config.accessKeySecret + '&').update(`POST&%2F&${encode(canonical)}`).digest('base64');
  return canonical + '&Signature=' + encode(signature);
}

function verdict(body) {
  if (body?.Code !== 200 || !body.Data || !['none', 'low', 'medium', 'high'].includes(body.Data.RiskLevel)
    || !Array.isArray(body.Data.Result) || !body.Data.Result.length) throw new Error('provider_response');
  const labels = body.Data.Result.map(r => ({ label: String(r.Label || '').slice(0, 120),
    description: String(r.Description || '').slice(0, 200),
    ...(typeof r.Confidence === 'number' ? { confidence: r.Confidence } : {}) }));
  // Unknown/malformed label data must never be interpreted as a clean result.
  if (labels.some(r => !r.label)) throw new Error('provider_response');
  return { riskLevel: body.Data.RiskLevel, labels, requestId: String(body.RequestId || '').slice(0, 100) };
}

function createClient(config, fetchImpl = fetch) {
  async function call(action, service, parameters) {
    try {
      const response = await fetchImpl(`https://${config.endpoint}/`, { method: 'POST', redirect: 'error',
        signal: AbortSignal.timeout(15000), headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
        body: signedBody(config, action, service, parameters) });
      if (!response.ok) throw new Error('provider_http');
      // Do not retain raw provider errors (they may contain credentials or submitted content).
      let bytes = 0; const chunks = [];
      for await (const chunk of response.body) {
        bytes += chunk.length;
        if (bytes > 1024 * 1024) throw new Error('provider_response');
        chunks.push(Buffer.from(chunk));
      }
      return verdict(JSON.parse(Buffer.concat(chunks).toString('utf8')));
    } catch { throw new Error('provider_unavailable'); }
  }
  return {
    text: (content, dataId) => call('TextModerationPlus', config.textService, { content, dataId }),
    image: (imageUrl, dataId) => call('ImageModeration', config.imageService, { imageUrl, dataId })
  };
}

module.exports = { configuration, signedBody, verdict, createClient, hash };
