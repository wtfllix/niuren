import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import type { CinemaPlatform } from "./types";

export class CinemaVideoLinkError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
    this.name = "CinemaVideoLinkError";
  }
}

export type ParsedCinemaVideo = {
  platform: CinemaPlatform;
  externalId: string;
  part: number;
  sourceUrl: string;
};

export type ParsedVideoInput =
  | ({ kind: "video" } & ParsedCinemaVideo)
  | { kind: "short"; shortUrl: string };

const BVID_EXACT = /^BV[0-9A-Za-z]{10}$/;
const BILIBILI_HOSTS = new Set(["bilibili.com", "www.bilibili.com", "m.bilibili.com"]);
const SHORT_HOSTS = new Set(["b23.tv", "www.b23.tv"]);
const MAX_PART = 10_000;
const MAX_REDIRECTS = 3;
const SINGLE_HOP_TIMEOUT_MS = 5_000;
const TOTAL_RESOLVE_TIMEOUT_MS = 10_000;

export function buildCanonicalBilibiliUrl(bvid: string, part = 1): string {
  if (!BVID_EXACT.test(bvid)) {
    throw new CinemaVideoLinkError("无效的 BV 号格式。");
  }
  if (!Number.isSafeInteger(part) || part < 1 || part > MAX_PART) {
    throw new CinemaVideoLinkError(`分 P 参数必须为 1 到 ${MAX_PART} 之间的整数。`);
  }
  return part > 1
    ? `https://www.bilibili.com/video/${bvid}/?p=${part}`
    : `https://www.bilibili.com/video/${bvid}/`;
}

export function parseCinemaVideoInput(rawInput: string): ParsedVideoInput {
  if (typeof rawInput !== "string") {
    throw new CinemaVideoLinkError("请输入 B 站视频链接或 BV 号。");
  }
  const input = rawInput.trim();
  if (!input || input.length > 1000) {
    throw new CinemaVideoLinkError("请输入有效的 B 站视频链接或 BV 号（不超过 1000 字符）。");
  }
  if (/[<>]/.test(input) || /<iframe/i.test(input) || /^(javascript|data|file|vbscript):/i.test(input)) {
    throw new CinemaVideoLinkError("不接受 HTML、脚本或非 HTTP(S) 链接。");
  }

  if (BVID_EXACT.test(input)) {
    return {
      kind: "video",
      platform: "bilibili",
      externalId: input,
      part: 1,
      sourceUrl: buildCanonicalBilibiliUrl(input, 1),
    };
  }

  let url: URL;
  try {
    url = new URL(input);
  } catch {
    throw new CinemaVideoLinkError("请填写完整的 B 站视频链接、b23.tv 短链接或标准 BV 号。");
  }

  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new CinemaVideoLinkError("仅允许使用 HTTP 或 HTTPS 协议的 B 站链接。");
  }
  if (url.username || url.password) {
    throw new CinemaVideoLinkError("链接不得包含用户名或密码信息。");
  }
  if (url.port) {
    throw new CinemaVideoLinkError("链接不得指定非默认端口。");
  }

  const hostname = url.hostname.toLowerCase();

  if (SHORT_HOSTS.has(hostname)) {
    if (!/^\/[0-9A-Za-z]{1,32}\/?$/.test(url.pathname)) {
      throw new CinemaVideoLinkError("无效的 b23.tv 短链接路径。");
    }
    const cleanPath = url.pathname.replace(/\/$/, "");
    return {
      kind: "short",
      shortUrl: `https://b23.tv${cleanPath}`,
    };
  }

  if (!BILIBILI_HOSTS.has(hostname)) {
    throw new CinemaVideoLinkError("当前仅支持哔哩哔哩（bilibili.com / b23.tv）视频链接。");
  }

  const match = url.pathname.match(/^\/video\/(BV[0-9A-Za-z]{10})\/?$/);
  if (!match) {
    throw new CinemaVideoLinkError("未能从链接中识别有效的 B 站 BV 视频地址。");
  }
  const bvid = match[1];

  // Check for duplicate/ambiguous `p` query parameters.
  const pValues = url.searchParams.getAll("p");
  if (pValues.length > 1) {
    throw new CinemaVideoLinkError("链接包含多个重复的分 P 参数，请确认后重试。");
  }
  let part = 1;
  if (pValues.length === 1 && pValues[0] !== "") {
    const rawPart = pValues[0].trim();
    if (!/^[1-9]\d{0,4}$/.test(rawPart)) {
      throw new CinemaVideoLinkError("视频分 P 参数必须为正整数。");
    }
    const parsedPart = Number(rawPart);
    if (!Number.isSafeInteger(parsedPart) || parsedPart < 1 || parsedPart > MAX_PART) {
      throw new CinemaVideoLinkError(`视频分 P 参数必须在 1 到 ${MAX_PART} 之间。`);
    }
    part = parsedPart;
  }

  return {
    kind: "video",
    platform: "bilibili",
    externalId: bvid,
    part,
    sourceUrl: buildCanonicalBilibiliUrl(bvid, part),
  };
}

export function isPrivateOrReservedIp(ip: string): boolean {
  const version = isIP(ip);
  if (version === 4) {
    const parts = ip.split(".").map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    if (a === 169 && b === 254) return true; // link-local / cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 192 && b === 0) return true;
    if (a === 198 && (b === 18 || b === 19)) return true;
    if (a >= 224) return true; // multicast / reserved
    return false;
  }
  if (version === 6) {
    const normalized = ip.toLowerCase();
    if (normalized === "::" || normalized === "::1") return true;
    if (normalized.startsWith("::ffff:")) {
      const mapped = normalized.slice("::ffff:".length);
      if (isIP(mapped) === 4) return isPrivateOrReservedIp(mapped);
    }
    if (normalized.startsWith("fc") || normalized.startsWith("fd")) return true; // unique local
    if (/^fe[89ab]/.test(normalized)) return true; // link-local
    if (normalized.startsWith("ff")) return true; // multicast
    return false;
  }
  return true;
}

export type LookupFn = (hostname: string) => Promise<Array<{ address: string }>>;

export async function assertSafePublicHost(
  hostname: string,
  lookupFn: LookupFn = (host) => lookup(host, { all: true }),
): Promise<void> {
  const normalized = hostname.toLowerCase();
  if (normalized === "localhost" || normalized.endsWith(".local") || normalized.endsWith(".internal")) {
    throw new CinemaVideoLinkError("拒绝访问本地或内网地址。", 400);
  }
  if (isIP(normalized)) {
    throw new CinemaVideoLinkError("禁止直接使用 IP 地址作为目标主机。", 400);
  }
  let records: Array<{ address: string }>;
  try {
    records = await lookupFn(normalized);
  } catch {
    throw new CinemaVideoLinkError("目标域名 DNS 解析失败。", 502);
  }
  if (!records.length) {
    throw new CinemaVideoLinkError("目标域名没有有效的解析记录。", 502);
  }
  for (const record of records) {
    if (isPrivateOrReservedIp(record.address)) {
      throw new CinemaVideoLinkError("目标地址解析到受限内网 IP，已拒绝请求。", 400);
    }
  }
}

export type ResolveShortUrlOptions = {
  fetchImpl?: typeof fetch;
  lookupFn?: LookupFn;
  now?: () => number;
};

export async function resolveCinemaVideoInput(
  rawInput: string,
  options: ResolveShortUrlOptions = {},
): Promise<ParsedCinemaVideo> {
  const parsed = parseCinemaVideoInput(rawInput);
  if (parsed.kind === "video") {
    return {
      platform: parsed.platform,
      externalId: parsed.externalId,
      part: parsed.part,
      sourceUrl: parsed.sourceUrl,
    };
  }

  const fetchImpl = options.fetchImpl ?? fetch;
  const now = options.now ?? Date.now;
  const startedAt = now();
  let currentShortUrl = parsed.shortUrl;

  for (let hop = 0; hop < MAX_REDIRECTS; hop += 1) {
    const elapsed = now() - startedAt;
    const remaining = TOTAL_RESOLVE_TIMEOUT_MS - elapsed;
    if (remaining <= 0) {
      throw new CinemaVideoLinkError("B 站短链接解析超时，请在浏览器打开后粘贴标准 BV 链接。", 504);
    }

    const current = new URL(currentShortUrl);
    if (!SHORT_HOSTS.has(current.hostname.toLowerCase())) {
      throw new CinemaVideoLinkError("短链接跳转到了不允许的主机。", 400);
    }
    await assertSafePublicHost(current.hostname, options.lookupFn);

    let response: Response;
    try {
      response = await fetchImpl(currentShortUrl, {
        method: "GET",
        headers: {
          "User-Agent": "Mozilla/5.0 (compatible; NiurenCinema/1.0)",
          Referer: "https://www.bilibili.com/",
        },
        redirect: "manual",
        signal: AbortSignal.timeout(Math.min(SINGLE_HOP_TIMEOUT_MS, remaining)),
        cache: "no-store",
      });
    } catch {
      throw new CinemaVideoLinkError("B 站短链接请求失败或超时，请在浏览器打开后粘贴标准 BV 链接。", 502);
    }

    const location = response.headers.get("location");
    await response.body?.cancel().catch(() => {});

    if (![301, 302, 303, 307, 308].includes(response.status) || !location) {
      throw new CinemaVideoLinkError("无法解析该 b23.tv 短链接，请直接在浏览器打开后粘贴标准 BV 链接。", 502);
    }

    let nextHref: string;
    try {
      nextHref = new URL(location, currentShortUrl).href;
    } catch {
      throw new CinemaVideoLinkError("短链接返回了无效的跳转地址。", 400);
    }

    const nextParsed = parseCinemaVideoInput(nextHref);
    if (nextParsed.kind === "video") {
      return {
        platform: nextParsed.platform,
        externalId: nextParsed.externalId,
        part: nextParsed.part,
        sourceUrl: nextParsed.sourceUrl,
      };
    }
    currentShortUrl = nextParsed.shortUrl;
  }

  throw new CinemaVideoLinkError("B 站短链接跳转次数过多，请在浏览器打开后粘贴标准 BV 链接。", 502);
}

/**
 * Strict server-side normalization for saving clips:
 * only accepts canonicalizable BV links or pure BV IDs (no unverified short links).
 */
export function normalizeSavedCinemaVideo(rawInput: string): ParsedCinemaVideo {
  const parsed = parseCinemaVideoInput(rawInput);
  if (parsed.kind !== "video") {
    throw new CinemaVideoLinkError("保存切片前请先解析 b23.tv 短链接，或直接粘贴标准 B 站 BV 视频链接。");
  }
  return {
    platform: parsed.platform,
    externalId: parsed.externalId,
    part: parsed.part,
    sourceUrl: parsed.sourceUrl,
  };
}
