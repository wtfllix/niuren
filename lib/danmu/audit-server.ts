import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { hasAuditSession, signAuditSnapshot, validAuditSnapshot } from "./audit-auth";
import { AuditUpstreamError, auditCursorSchema, fetchAuditMessages } from "./audit-client";
import { AUDIT_HISTORY_SIZE, AUDIT_HOT_LIMIT, AUDIT_KEYWORD_MAX, AUDIT_SENDER_NAME_MAX, AUDIT_UID_MAX, type AuditHistory } from "./audit-types";

const minute = 60_000;
const day = 24 * 60 * minute;
const beijingOffset = 8 * 60 * minute;
const retentionMs = 30 * day;
const uid = z.string().max(AUDIT_UID_MAX).refine((value) => !value.includes("\0"));
const keyword = z.string().max(AUDIT_KEYWORD_MAX).refine((value) => !value.includes("\0"));
const historyInput = z.strictObject({
  uid: uid.default(""),
  keyword: keyword.default(""),
  senderName: z.string().max(AUDIT_SENDER_NAME_MAX).refine((value) => !value.includes("\0")).trim().default(""),
  order: z.enum(["asc", "desc"]).default("desc"),
  dayOffset: z.number().int().min(0).max(30).optional(),
  date: z.iso.date().optional(),
  range: z.strictObject({ from: z.iso.datetime(), to: z.iso.datetime() }).optional(),
  snapshot: z.string().regex(/^\d{13}\.[A-Za-z0-9_-]{43}$/).optional(),
  cursor: auditCursorSchema.optional(),
}).refine(({ cursor, snapshot, range, date, dayOffset }) =>
  (!cursor || snapshot) && [range, date, dayOffset].filter((value) => value !== undefined).length <= 1);
const decimal = (min: number, max: number, fallback: number) => z.string().regex(/^\d{1,4}$/)
  .transform(Number).pipe(z.number().int().min(min).max(max)).optional().transform((value) => value ?? fallback);
const hotInput = z.strictObject({
  window: z.enum(["10s", "30s"]).default("10s"),
  threshold: decimal(2, 1000, 5),
  limit: decimal(1, 100, AUDIT_HOT_LIMIT),
});

export function auditJson(body: unknown, status = 200, retryAfter?: string) {
  const headers = new Headers({ "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow" });
  if (retryAfter) headers.set("Retry-After", retryAfter);
  return NextResponse.json(body, { status, headers });
}

export function auditOriginAllowed(request: NextRequest) {
  const origin = request.headers.get("origin");
  try {
    const configured = new URL(process.env.NEXT_PUBLIC_SITE_URL || request.nextUrl.origin).origin;
    return origin === configured || (process.env.NODE_ENV !== "production" && origin === request.nextUrl.origin);
  } catch {
    return false;
  }
}

export function requireAuditSession(request: NextRequest) {
  return hasAuditSession(request.headers) ? null : auditJson({ error: "审计会话已失效，请重新登录。" }, 401);
}

type Bucket = { count: number; until: number };
declare global {
  var niurenAuditLimits: Map<string, Bucket> | undefined;
}
const buckets = globalThis.niurenAuditLimits ??= new Map<string, Bucket>();

export function auditRateLimit(request: NextRequest, type: "login" | "history", now = Date.now()) {
  const key = `${type}:${(request.headers.get("x-real-ip") ?? "unknown").slice(0, 80)}`;
  const duration = type === "login" ? 15 * minute : minute;
  const maximum = type === "login" ? 8 : 30;
  for (const [id, bucket] of buckets) {
    if (bucket.until <= now) buckets.delete(id);
  }
  const bucket = buckets.get(key);
  if (bucket && bucket.count >= maximum) {
    return auditJson({ error: "请求过于频繁，请稍后重试。" }, 429, String(Math.ceil((bucket.until - now) / 1000)));
  }
  if (bucket) bucket.count += 1;
  else if (buckets.size < 5000) buckets.set(key, { count: 1, until: now + duration });
  else return auditJson({ error: "请求过于频繁，请稍后重试。" }, 429, "60");
  return null;
}

export async function auditReadJson(request: NextRequest, maxBytes: number) {
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    return auditJson({ error: "请求格式无效。" }, 415);
  }
  const tooLarge = () => auditJson({ error: "请求内容过大。" }, 413);
  if (Number(request.headers.get("content-length")) > maxBytes) return tooLarge();
  const reader = request.body?.getReader();
  if (!reader) return auditJson({ error: "请求内容无效。" }, 400);

  try {
    let size = 0;
    let text = "";
    const decoder = new TextDecoder("utf-8", { fatal: true });
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > maxBytes) {
        void reader.cancel().catch(() => {});
        return tooLarge();
      }
      text += decoder.decode(chunk.value, { stream: true });
    }
    return { value: JSON.parse(text + decoder.decode()) as unknown };
  } catch {
    return auditJson({ error: "请求内容无效。" }, 400);
  } finally {
    reader.releaseLock();
  }
}

export function auditUpstreamFailure(error: unknown) {
  if (error instanceof AuditUpstreamError) {
    if (error.status === 429) return auditJson({ error: "数据源请求过于频繁，正在等待重试。" }, 429, error.retryAfter);
    if (error.status === 504) return auditJson({ error: "历史查询超时，请重试或缩小筛选条件。" }, 504);
  }
  return auditJson({ error: "弹幕数据暂不可用，请稍后重试。" }, 503);
}

export async function queryAuditHistory(body: unknown, now = Date.now()) {
  const parsed = historyInput.safeParse(body);
  if (!parsed.success) return auditJson({ error: "查询条件或分页参数无效。" }, 400);
  const { uid, keyword, senderName, order, dayOffset = 0, date, range, snapshot, cursor } = parsed.data;
  const settings = [uid, keyword, order, range?.from ?? date ?? String(dayOffset), range?.to ?? ""];
  if (senderName) settings.push(senderName);
  let anchor = String(now);
  if (snapshot) {
    const [issuedAt, signature] = snapshot.split(".");
    anchor = issuedAt;
    if (!validAuditSnapshot(signature, anchor, ...settings)) {
      return auditJson({ error: "分页条件已变化，请重新查询。" }, 400);
    }
    if (now < Number(anchor) || now - Number(anchor) >= retentionMs) {
      return auditJson({ error: "分页已过期，请刷新当前查询。" }, 400);
    }
  }

  const anchorMs = Number(anchor);
  const midnight = Math.floor((anchorMs + beijingOffset) / day) * day - beijingOffset;
  const dayStart = date ? Date.parse(`${date}T00:00:00+08:00`) : midnight - dayOffset * day;
  const start = range ? Date.parse(range.from) : dayStart;
  const end = range ? Date.parse(range.to) : dayStart + day;
  const fromMs = Math.max(start, now - retentionMs);
  const toMs = Math.min(end, anchorMs);
  if (start >= end || fromMs > toMs || (fromMs === toMs && (range || dayOffset > 0))) {
    return auditJson({ error: "请选择最近 30 天内有效的起止时间。" }, 400);
  }
  const from = new Date(fromMs).toISOString();
  const to = new Date(toMs).toISOString();
  const lower = from.replace("Z", "000Z");
  const upper = to.replace("Z", "000Z");
  if (cursor && (cursor.occurred_at < lower || cursor.occurred_at >= upper)) {
    return auditJson({ error: "游标已超出当前查询范围，请刷新查询。" }, 400);
  }

  try {
    const rows = fromMs === toMs ? [] : await fetchAuditMessages({ uid, keyword, senderName }, from, to, order, cursor);
    const messages = rows.slice(0, AUDIT_HISTORY_SIZE);
    const last = messages.at(-1);
    const result: AuditHistory = {
      messages,
      snapshot: snapshot ?? `${anchor}.${signAuditSnapshot(anchor, ...settings)}`,
      range: { from, to },
      olderDay: !range && dayStart > now - retentionMs
        ? new Date(dayStart + beijingOffset - day).toISOString().slice(0, 10)
        : null,
      next: last && rows.length > AUDIT_HISTORY_SIZE ? { occurred_at: last.occurred_at, ingest_id: last.ingest_id } : null,
    };
    return auditJson(result);
  } catch (error) {
    return auditUpstreamFailure(error);
  }
}

export function parseAuditHotParams(search: URLSearchParams) {
  const input: Record<string, string> = Object.create(null);
  for (const [key, value] of search) {
    if (Object.hasOwn(input, key)) return null;
    input[key] = value;
  }
  const result = hotInput.safeParse(input);
  return result.success ? result.data : null;
}
