import "server-only";
import {
  upstreamRoomsSchema,
  upstreamStudioMessagesSchema,
  type UpstreamRoom,
} from "@/lib/danmu/schemas";
import {
  getDanmuLive,
  getDanmuSessions,
  DanmuApiError,
} from "@/lib/danmu/client";
import type { StudioBootstrapResponse, StudioChatEvent } from "@/lib/danmu/studio-types";

type StudioConfiguration = {
  baseUrl: string;
  token: string;
  externalRoomId: string;
};

function studioConfiguration(): StudioConfiguration {
  const configuredBaseUrl = process.env.DANMU_API_BASE_URL?.trim();
  const token = process.env.DANMU_API_TOKEN?.trim() || process.env.ADMIN_API_TOKEN?.trim();
  const externalRoomId = process.env.DANMU_EXTERNAL_ROOM_ID?.trim();
  if (!configuredBaseUrl || !token || !externalRoomId) {
    throw new DanmuApiError("NOT_CONFIGURED", "实时事件流尚未配置", 503);
  }
  let url: URL;
  try { url = new URL(configuredBaseUrl); }
  catch { throw new DanmuApiError("INVALID_CONFIGURATION", "实时事件流配置无效", 503); }
  if (url.protocol !== "https:" && process.env.NODE_ENV === "production") {
    throw new DanmuApiError("INVALID_CONFIGURATION", "生产环境实时事件流必须使用 HTTPS", 503);
  }
  return { baseUrl: url.origin, token, externalRoomId };
}

async function listenerJson<T>(
  configuration: StudioConfiguration,
  path: string,
  parse: (value: unknown) => T,
  signal?: AbortSignal,
) {
  let response: Response;
  try {
    response = await fetch(new URL(path, configuration.baseUrl), {
      headers: { Authorization: `Bearer ${configuration.token}`, Accept: "application/json" },
      cache: "no-store",
      signal,
    });
  } catch {
    throw new DanmuApiError("UPSTREAM_UNAVAILABLE", "监听器暂时不可用", 503);
  }
  if (!response.ok) throw new DanmuApiError("UPSTREAM_UNAVAILABLE", "监听器暂时不可用", 502);
  try { return parse(await response.json()); }
  catch { throw new DanmuApiError("INVALID_UPSTREAM_RESPONSE", "监听器响应格式无效", 502); }
}

async function configuredRoom(configuration: StudioConfiguration, signal?: AbortSignal): Promise<UpstreamRoom> {
  const rooms = await listenerJson(configuration, "/api/v1/rooms", (value) => upstreamRoomsSchema.parse(value), signal);
  const room = rooms.find((item) => item.external_room_id === configuration.externalRoomId);
  if (!room) throw new DanmuApiError("ROOM_NOT_FOUND", "没有找到配置的直播间", 404);
  return room;
}

export async function openDanmuStudioEventStream(lastEventId: string | null, signal: AbortSignal) {
  const configuration = studioConfiguration();
  const room = await configuredRoom(configuration, signal);
  const headers = new Headers({
    Authorization: `Bearer ${configuration.token}`,
    Accept: "text/event-stream",
  });
  if (lastEventId !== null) headers.set("Last-Event-ID", lastEventId);
  try {
    return await fetch(
      new URL(`/api/v1/rooms/${encodeURIComponent(room.id)}/events`, configuration.baseUrl),
      { headers, cache: "no-store", signal },
    );
  } catch {
    throw new DanmuApiError("UPSTREAM_UNAVAILABLE", "实时事件流暂时不可用", 503);
  }
}

async function studioRecentChats(): Promise<StudioChatEvent[]> {
  const configuration = studioConfiguration();
  const room = await configuredRoom(configuration);
  const messages = await listenerJson(
    configuration,
    `/api/v1/rooms/${encodeURIComponent(room.id)}/messages?limit=30`,
    (value) => upstreamStudioMessagesSchema.parse(value),
  );
  return messages
    .filter((message) => message.content.trim().length > 0)
    .map((message) => ({
      eventType: "chat" as const,
      priority: "normal" as const,
      id: message.ingest_id,
      sourceMessageId: message.source_message_id ?? null,
      sourcePushMessageId: message.source_push_message_id ?? null,
      roomId: message.room_id,
      sessionId: message.session_id,
      occurredAt: message.occurred_at,
      sender: {
        uid: message.sender_uid,
        name: message.sender_name,
        avatar: null,
      },
      content: message.content.trim(),
      fanBadge: null,
    }));
}

export async function getDanmuStudioBootstrap(): Promise<StudioBootstrapResponse> {
  const [live, chats, sessionResult] = await Promise.all([
    getDanmuLive(),
    studioRecentChats(),
    getDanmuSessions().catch(() => null),
  ]);
  return {
    generatedAt: new Date().toISOString(),
    room: live.room,
    session: sessionResult?.items.find((item) => item.status === "active") ?? sessionResult?.items[0] ?? null,
    messageCount: null,
    chats,
  };
}
