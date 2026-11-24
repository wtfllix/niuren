import "server-only";
import { z } from "zod";
import { AUDIT_HISTORY_SIZE, type AuditCursor, type AuditFilters, type AuditOrder, type AuditWindow } from "./audit-types";

const internalOrigin = "http://danmu-listener:3000";
export const auditMicrosecondTime = z.iso.datetime({ precision: 6 });
export const auditCursorSchema = z.strictObject({ occurred_at: auditMicrosecondTime, ingest_id: z.guid() });
const time = z.iso.datetime();
const count = z.number().int().nonnegative();
const message = z.object({
  ...auditCursorSchema.shape,
  room_id: z.guid(),
  session_id: z.guid().nullable(),
  received_at: time,
  sender_uid: z.string().nullable(),
  sender_name: z.string(),
  content: z.string(),
});
const hot = z.object({
  room_id: z.guid(),
  window: z.enum(["10s", "30s"]),
  threshold: z.number().int().min(2).max(1000),
  window_start: time,
  window_end: time,
  generated_at: time,
  total_messages: count,
  users_truncated: z.boolean(),
  contents_truncated: z.boolean(),
  high_frequency_users: z.array(z.object({
    sender_uid: z.string().regex(/^[0-9]*[1-9][0-9]*$/),
    count,
    last_occurred_at: auditMicrosecondTime,
  })).max(100),
  high_frequency_contents: z.array(z.object({
    content: z.string(),
    count,
    unique_sender_count: count,
    last_occurred_at: auditMicrosecondTime,
  })).max(100),
});

type Upstream = { origin: string; token: string; roomId: string };
export class AuditUpstreamError extends Error {
  constructor(readonly status: 429 | 503 | 504, readonly retryAfter?: string) {
    super("Audit upstream unavailable");
  }
}

function upstream(): Upstream {
  const token = process.env.DANMU_AUDIT_API_TOKEN?.trim();
  const room = z.guid().safeParse(process.env.DANMU_AUDIT_ROOM_ID?.trim());
  try {
    const url = new URL(process.env.DANMU_AUDIT_API_BASE_URL?.trim() ?? "");
    const originOnly = !url.username && !url.password && url.href === `${url.origin}/`;
    if (token && room.success && originOnly && (url.protocol === "https:" || url.origin === internalOrigin)) {
      return { origin: url.origin, token, roomId: room.data.toLowerCase() };
    }
  } catch {
    // Invalid deployment configuration is surfaced as an unavailable data source.
  }
  throw new AuditUpstreamError(503);
}

function safeRetryAfter(value: string | null) {
  if (value && /^\d{1,9}$/.test(value)) return value;
  if (value && /^[A-Z][a-z]{2}, \d{2} [A-Z][a-z]{2} \d{4} \d{2}:\d{2}:\d{2} GMT$/.test(value)) {
    const date = new Date(value);
    if (Number.isFinite(date.getTime())) return date.toUTCString();
  }
  return "2";
}

async function readUpstream<T>(
  config: Upstream, endpoint: "messages" | "frequency", params: URLSearchParams, schema: z.ZodType<T>,
): Promise<T> {
  const path = endpoint === "messages" ? `/api/v1/rooms/${config.roomId}/messages` : "/api/v1/analytics/audit-frequency";
  const url = new URL(path, config.origin);
  url.search = params.toString();
  const signal = AbortSignal.timeout(endpoint === "messages" ? 8000 : 5000);
  try {
    const response = await fetch(url, {
      method: "GET",
      headers: { Authorization: `Bearer ${config.token}`, Accept: "application/json" },
      cache: "no-store",
      redirect: "error",
      signal,
    });
    if (response.status === 429) throw new AuditUpstreamError(429, safeRetryAfter(response.headers.get("retry-after")));
    if (!response.ok) throw new AuditUpstreamError(503);
    if (params.get("order") === "asc" && response.headers.get("X-Danmu-History-Order") !== "asc") {
      throw new AuditUpstreamError(503);
    }
    if (params.has("sender_name") && response.headers.get("X-Danmu-History-Name-Filter") !== "literal") {
      throw new AuditUpstreamError(503);
    }
    return schema.parse(await response.json());
  } catch (error) {
    if (error instanceof AuditUpstreamError) throw error;
    throw new AuditUpstreamError(signal.aborted && endpoint === "messages" ? 504 : 503);
  }
}

export async function fetchAuditMessages(filters: AuditFilters, from: string, to: string, order: AuditOrder, cursor?: AuditCursor) {
  const config = upstream();
  const params = new URLSearchParams({
    from, to, keyword_mode: "literal", time_precision: "us", limit: String(AUDIT_HISTORY_SIZE + 1),
  });
  if (order === "asc") params.set("order", order);
  if (filters.uid) params.set("sender_uid", filters.uid);
  if (filters.senderName) params.set("sender_name", filters.senderName);
  if (filters.keyword) params.set("keyword", filters.keyword);
  if (cursor) {
    params.set("cursor_at", cursor.occurred_at);
    params.set("cursor_id", cursor.ingest_id);
  }
  const rows = await readUpstream(config, "messages", params, z.array(message).max(AUDIT_HISTORY_SIZE + 1));
  if (rows.some((row) => row.room_id.toLowerCase() !== config.roomId)) throw new AuditUpstreamError(503);
  return rows.map(({ ingest_id, occurred_at, sender_uid, sender_name, content }) => ({
    ingest_id, occurred_at, sender_uid, sender_name, content,
  }));
}

const hotRequests = new Map<string, Promise<z.infer<typeof hot>>>();

export async function fetchAuditHot(window: AuditWindow, threshold: number, limit: number) {
  const config = upstream();
  const params = new URLSearchParams({ room_id: config.roomId, window, threshold: String(threshold), limit: String(limit) });
  const key = `${config.origin}?${params}`;
  let pending = hotRequests.get(key);
  if (!pending) {
    pending = readUpstream(config, "frequency", params, hot);
    hotRequests.set(key, pending);
  }

  try {
    const result = await pending;
    if (result.room_id.toLowerCase() !== config.roomId || result.window !== window || result.threshold !== threshold
        || result.high_frequency_users.length > limit || result.high_frequency_contents.length > limit) {
      throw new AuditUpstreamError(503);
    }
    const { room_id, ...data } = result;
    void room_id;
    return data;
  } finally {
    if (hotRequests.get(key) === pending) hotRequests.delete(key);
  }
}
