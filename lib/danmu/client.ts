import {
  safeDecimalNumber,
  upstreamCountsSchema,
  upstreamRoomsSchema,
  upstreamRoomLiveStatusSchema,
  upstreamMessagesSchema,
  upstreamRealtimeTopMessagesSchema,
  upstreamSessionsSchema,
  upstreamSessionTopMessagesSchema,
  upstreamTopMessagesSchema,
  upstreamWindowTopMessagesSchema,
  type UpstreamRoom,
  type UpstreamSession,
} from "@/lib/danmu/schemas";
import { createDanmuRange, createSessionRange, shanghaiDate, validDanmuDate, danmuDayWindows } from "@/lib/danmu/range";
import { createMeaningfulRanking } from "@/lib/danmu/content";
import type {
  DanmuCountsResponse,
  DanmuDayTopMessagesResponse,
  DanmuLiveResponse,
  DanmuRoomLiveStatus,
  DanmuRecentMessagesResponse,
  DanmuRealtimeTopMessagesResponse,
  DanmuScope,
  DanmuSessionTopMessagesResponse,
  DanmuSessionsResponse,
} from "@/lib/danmu/types";

type Schema<T> = { parse(value: unknown): T };

export class DanmuApiError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly status = 503,
    public readonly retryAfter?: string,
  ) {
    super(message);
  }
}

function getConfiguration() {
  const baseUrl = process.env.DANMU_API_BASE_URL?.trim();
  const token = process.env.DANMU_API_TOKEN?.trim();
  const externalRoomId = process.env.DANMU_EXTERNAL_ROOM_ID?.trim();
  if (!baseUrl || !token || !externalRoomId) {
    throw new DanmuApiError("NOT_CONFIGURED", "弹幕数据源尚未配置");
  }
  let url: URL;
  try {
    url = new URL(baseUrl);
  } catch {
    throw new DanmuApiError("INVALID_CONFIGURATION", "弹幕数据源地址无效");
  }
  if (url.protocol !== "https:" && process.env.NODE_ENV === "production") {
    throw new DanmuApiError("INVALID_CONFIGURATION", "生产环境弹幕数据源必须使用 HTTPS");
  }
  return {
    baseUrl: url.origin,
    token,
    externalRoomId,
    testMode: process.env.DANMU_TEST_MODE === "true",
  };
}

async function requestUpstream<T>(path: string, schema: Schema<T>, timeout = 8_000) {
  const configuration = getConfiguration();
  let response: Response;
  try {
    response = await fetch(new URL(path, configuration.baseUrl), {
      headers: { Authorization: `Bearer ${configuration.token}`, Accept: "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(timeout),
    });
  } catch {
    throw new DanmuApiError("UPSTREAM_UNAVAILABLE", "弹幕数据源暂时不可用");
  }
  if (!response.ok) {
    if (response.status === 429) {
      const retryAfter = response.headers.get("Retry-After");
      throw new DanmuApiError("RATE_LIMITED", "请求过于频繁，请稍后重试", 429,
        retryAfter && /^\d{1,6}$/.test(retryAfter) ? retryAfter : undefined);
    }
    throw new DanmuApiError("UPSTREAM_UNAVAILABLE", "弹幕数据源暂时不可用");
  }
  try {
    return schema.parse(await response.json());
  } catch {
    throw new DanmuApiError("INVALID_UPSTREAM_RESPONSE", "弹幕数据格式暂时不兼容");
  }
}

let cachedRoom: { key: string; expiresAt: number; room: UpstreamRoom } | null = null;
let cachedRoomId: { key: string; expiresAt: number; id: string } | null = null;
let pendingRoom: { key: string; promise: Promise<UpstreamRoom> } | null = null;

function roomCacheKey(configuration: ReturnType<typeof getConfiguration>) {
  return JSON.stringify([configuration.baseUrl, configuration.token, configuration.externalRoomId]);
}

async function getRoom() {
  const configuration = getConfiguration();
  const key = roomCacheKey(configuration);
  if (cachedRoom?.key === key && cachedRoom.expiresAt > Date.now()) return cachedRoom.room;
  if (pendingRoom?.key === key) return pendingRoom.promise;
  const promise = (async () => {
    const rooms = await requestUpstream("/api/v1/rooms", upstreamRoomsSchema);
    const room = rooms.find((item) => item.external_room_id === configuration.externalRoomId);
    if (!room) throw new DanmuApiError("ROOM_NOT_FOUND", "没有找到配置的直播间");
    return room;
  })();
  pendingRoom = { key, promise };
  try {
    const room = await promise;
    if (pendingRoom?.promise === promise) {
      cachedRoom = { key, expiresAt: Date.now() + 10_000, room };
      cachedRoomId = { key, expiresAt: Date.now() + 300_000, id: room.id };
    }
    return room;
  }
  finally { if (pendingRoom?.promise === promise) pendingRoom = null; }
}

async function getRoomId() {
  const key = roomCacheKey(getConfiguration());
  if (cachedRoomId?.key === key && cachedRoomId.expiresAt > Date.now()) return cachedRoomId.id;
  return (await getRoom()).id;
}

/** Platform authority, separate from getDanmuLive's collector runtime status. */
export async function getDanmuRoomLiveStatus(externalRoomId: string): Promise<DanmuRoomLiveStatus> {
  if (getConfiguration().externalRoomId !== externalRoomId) {
    throw new DanmuApiError("ROOM_MISMATCH", "直播状态目标房间不匹配");
  }
  const roomId = await getRoomId();
  const value = await requestUpstream(`/api/v1/rooms/${encodeURIComponent(roomId)}/live-status`, upstreamRoomLiveStatusSchema);
  if (value.room_id !== roomId || value.external_room_id !== externalRoomId) {
    throw new DanmuApiError("ROOM_MISMATCH", "监听器返回的直播状态房间不匹配");
  }
  return {
    roomId: value.room_id, externalRoomId: value.external_room_id, status: value.status,
    observedAt: value.observed_at, validUntil: value.valid_until,
    liveStartedAt: value.live_started_at, source: value.source,
    liveSessionId: value.live_session_id ?? null,
  };
}

function liveStatus(status: string): DanmuLiveResponse["room"]["liveStatus"] {
  if (status === "listening") return "live";
  if (status === "offline") return "offline";
  return "unknown";
}

function sessionStatus(status: string): "active" | "completed" | "unknown" {
  if (status === "active") return "active";
  if (status === "completed") return "completed";
  return "unknown";
}

function topItems(upstream: Array<{ rank: string; content: string; message_count: string; share: number }>, limit: number) {
  return createMeaningfulRanking(upstream.map((item) => ({
    rank: safeDecimalNumber(item.rank, "rank"),
    content: item.content,
    messageCount: safeDecimalNumber(item.message_count, "message_count"),
    share: item.share,
  })), limit);
}

export async function getDanmuLive(): Promise<DanmuLiveResponse> {
  const configuration = getConfiguration();
  const room = await getRoom();
  return {
    enabled: true,
    testMode: configuration.testMode,
    generatedAt: new Date().toISOString(),
    room: {
      roomId: room.external_room_id,
      anchorName: room.anchor_name,
      liveStatus: liveStatus(room.runtime_status),
      collectorStatus: room.runtime_status === "listening" ? "listening" : room.runtime_status === "offline" ? "idle" : "degraded",
      title: room.metadata?.title ?? null,
      category: room.metadata?.category ?? null,
      lastCheckedAt: room.last_checked_at,
      lastMessageAt: room.last_message_at,
    },
  };
}

export async function getDanmuSessions(): Promise<DanmuSessionsResponse> {
  const room = await getRoom();
  const sessions = await requestUpstream(`/api/v1/rooms/${encodeURIComponent(room.id)}/sessions`, upstreamSessionsSchema);
  return {
    generatedAt: new Date().toISOString(),
    items: sessions.map((session) => ({
      status: session.status === "active" ? "active" : session.status === "completed" ? "completed" : "unknown",
      startedAt: session.platform_started_at ?? session.detected_started_at,
      endedAt: session.platform_ended_at ?? session.detected_ended_at,
      title: session.metadata?.title ?? null,
      category: session.metadata?.category ?? null,
    })),
  };
}

export async function getDanmuRecentMessages(): Promise<DanmuRecentMessagesResponse> {
  const room = await getRoom();
  const messages = await requestUpstream(
    `/api/v1/rooms/${encodeURIComponent(room.id)}/messages?limit=30`,
    upstreamMessagesSchema,
  );
  return {
    generatedAt: new Date().toISOString(),
    items: messages
      .map((message) => ({ occurredAt: message.occurred_at, content: message.content.trim() }))
      .filter((message) => message.content.length > 0),
  };
}

export async function getDanmuCounts(scope: DanmuScope): Promise<DanmuCountsResponse> {
  const room = await getRoom();
  let range;
  if (scope === "session") {
    const sessions = await getDanmuSessions();
    const session = sessions.items.find((item) => item.status === "active") ?? sessions.items[0];
    if (!session) throw new DanmuApiError("SESSION_NOT_FOUND", "当前没有可用直播场次", 404);
    range = createSessionRange(session.startedAt, session.endedAt);
  } else {
    range = createDanmuRange(scope);
  }
  const parameters = new URLSearchParams({
    room_id: room.id,
    from: range.from.toISOString(),
    to: range.to.toISOString(),
    interval: range.interval,
  });
  const upstream = await requestUpstream(
    `/api/v1/analytics/message-counts?${parameters}`,
    upstreamCountsSchema,
    range.interval === "1m" ? 25_000 : 8_000,
  );
  const items = upstream.map((item) => ({
    bucketAt: item.bucket_at,
    messageCount: safeDecimalNumber(item.message_count, "message_count"),
  }));
  const messageCount = items.reduce((total, item) => total + item.messageCount, 0);
  const peakCandidate = items.reduce<(typeof items)[number] | null>((best, item) => (
    !best || item.messageCount > best.messageCount ? item : best
  ), null);
  const peak = peakCandidate && peakCandidate.messageCount > 0 ? peakCandidate : null;
  return {
    scope,
    from: range.from.toISOString(),
    to: range.to.toISOString(),
    interval: range.interval,
    generatedAt: new Date().toISOString(),
    dataComplete: null,
    items,
    summary: { messageCount, uniqueSenders: null, activeSessionCount: null, peak },
  };
}

export async function getDanmuTopMessages(now = new Date()): Promise<DanmuDayTopMessagesResponse> {
  return getDanmuTopMessagesForDate(shanghaiDate(now), 50);
}

export async function getDanmuTopMessagesForDate(date: string, limit = 100): Promise<DanmuDayTopMessagesResponse> {
  if (!validDanmuDate(date)) throw new DanmuApiError("INVALID_DATE", "日期无效或晚于今天", 400);
  const roomId = await getRoomId();
  const parameters = new URLSearchParams({ room_id: roomId, date, limit: "100" });
  const upstream = await requestUpstream(`/api/v1/analytics/top-messages?${parameters}`, upstreamTopMessagesSchema);
  return {
    scope: "day",
    date,
    session: null,
    generatedAt: new Date().toISOString(),
    dataComplete: null,
    items: topItems(upstream, limit),
  };
}

export async function getDanmuDayWindowTopMessages(date: string) {
  if (!validDanmuDate(date)) throw new DanmuApiError("INVALID_DATE", "日期无效或晚于今天", 400);
  const roomId = await getRoomId();
  const parameters = new URLSearchParams({ room_id: roomId, date, timezone: "Asia/Shanghai", window: "10m", limit: "50" });
  const result = await requestUpstream(`/api/v1/analytics/window-top-messages?${parameters}`, upstreamWindowTopMessagesSchema, 25_000);
  const asOf = new Date(result.as_of);
  const expected = danmuDayWindows(date, asOf);
  const invalid = () => new DanmuApiError("INVALID_UPSTREAM_RESPONSE", "监听器返回的分时快照不匹配");
  if (result.room_id !== roomId || result.date !== date || asOf.getTime() > Date.now() + 60_000
    || result.windows.length !== expected.length) throw invalid();
  const windows = result.windows.map((window, index) => {
    const target = expected[index];
    if (Date.parse(window.from) !== Date.parse(target.from) || Date.parse(window.to) !== Date.parse(target.to)) throw invalid();
    const skipped = window.data_complete === false || window.status === "collection_gap" || window.status === "raw_data_unavailable";
    if (window.status === "raw_data_unavailable") {
      if (window.total_messages !== null || window.items.length || window.data_complete !== false) throw invalid();
    } else {
      if (window.total_messages === null) throw invalid();
      const total = safeDecimalNumber(window.total_messages, "total_messages");
      if (window.status === "no_messages_observed" && (total !== 0 || window.items.length)) throw invalid();
      if (window.status === "data_available" && total === 0) throw invalid();
      if (window.status === "collection_gap" && window.data_complete !== false) throw invalid();
      let previous = Infinity;
      let sum = 0;
      for (const [position, item] of window.items.entries()) {
        const count = safeDecimalNumber(item.message_count, "message_count");
        if (safeDecimalNumber(item.rank, "rank") !== position + 1 || count > previous || count > total) throw invalid();
        previous = count;
        sum += count;
      }
      if (!Number.isSafeInteger(sum) || sum > total) throw invalid();
    }
    return { ...target, skipped, items: skipped ? [] : topItems(window.items, 50) };
  });
  return { windows };
}

export async function getDanmuWindowTopMessages(date: string, index: number) {
  const window = danmuDayWindows(date)[index];
  if (!Number.isInteger(index) || !window) throw new DanmuApiError("INVALID_WINDOW", "时段无效或尚未结束", 400);
  const roomId = await getRoomId();
  const parameters = new URLSearchParams({ room_id: roomId, at: window.to, windows: "10m", limit: "50" });
  const result = await requestUpstream(`/api/v1/analytics/realtime-top-messages?${parameters}`, upstreamRealtimeTopMessagesSchema);
  const ranking = result.windows.find((item) => item.window === "10m");
  if (!ranking || new Date(ranking.from).getTime() !== new Date(window.from).getTime()
    || new Date(ranking.to).getTime() !== new Date(window.to).getTime()) {
    throw new DanmuApiError("INVALID_UPSTREAM_RESPONSE", "监听器返回的时段不匹配");
  }
  if (ranking.data_complete === false) throw new DanmuApiError("INCOMPLETE_WINDOW", "该时段存在采集缺口，请稍后重试");
  return { ...window, items: topItems(ranking.items, 50) };
}

export async function getDanmuSessionTopMessages(): Promise<DanmuSessionTopMessagesResponse> {
  const room = await getRoom();
  const sessions = await requestUpstream(`/api/v1/rooms/${encodeURIComponent(room.id)}/sessions`, upstreamSessionsSchema);
  const session: UpstreamSession | undefined = sessions.find((item) => item.status === "active") ?? sessions[0];
  if (!session) throw new DanmuApiError("SESSION_NOT_FOUND", "当前没有可用直播场次", 404);
  const parameters = new URLSearchParams({ room_id: room.id, session_id: session.id, limit: "100" });
  const upstream = await requestUpstream(
    `/api/v1/analytics/session-top-messages?${parameters}`,
    upstreamSessionTopMessagesSchema,
  );
  return {
    scope: "session",
    date: null,
    session: {
      status: sessionStatus(upstream.session.status),
      startedAt: upstream.session.detected_started_at,
      endedAt: upstream.session.detected_ended_at,
      title: upstream.session.title,
    },
    generatedAt: upstream.generated_at,
    dataComplete: upstream.data_complete,
    items: topItems(upstream.items, 50),
  };
}

export async function getDanmuRealtimeTopMessages(): Promise<DanmuRealtimeTopMessagesResponse> {
  const room = await getRoom();
  const parameters = new URLSearchParams({
    room_id: room.id,
    windows: "1m,5m,10m",
    limit: "50",
  });
  const upstream = await requestUpstream(
    `/api/v1/analytics/realtime-top-messages?${parameters}`,
    upstreamRealtimeTopMessagesSchema,
  );
  return {
    asOf: upstream.as_of,
    generatedAt: upstream.generated_at,
    windows: upstream.windows.map((window) => ({
      window: window.window,
      from: window.from,
      to: window.to,
      totalMessages: safeDecimalNumber(window.total_messages, "total_messages"),
      dataComplete: window.data_complete,
      items: topItems(window.items, 10),
    })),
  };
}
