import type {
  StudioChatEvent,
  StudioFanBadge,
  StudioGiftEvent,
  StudioPaidMessage,
  StudioSender,
} from "@/lib/danmu/studio-types";

type UnknownRecord = Record<string, unknown>;

function record(value: unknown): UnknownRecord | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? value as UnknownRecord
    : null;
}

function field(value: UnknownRecord, camel: string, snake = camel) {
  return value[camel] ?? value[snake];
}

function stringField(value: UnknownRecord, camel: string, snake = camel) {
  const candidate = field(value, camel, snake);
  return typeof candidate === "string" && candidate.length ? candidate : null;
}

function stringValueField(value: UnknownRecord, camel: string, snake = camel) {
  const candidate = field(value, camel, snake);
  return typeof candidate === "string" ? candidate : null;
}

function nullableStringField(value: UnknownRecord, camel: string, snake = camel) {
  const candidate = field(value, camel, snake);
  return candidate === null || candidate === undefined
    ? null
    : typeof candidate === "string" ? candidate : null;
}

function numberField(value: UnknownRecord, camel: string, snake = camel) {
  const candidate = field(value, camel, snake);
  return typeof candidate === "number" && Number.isFinite(candidate) ? candidate : null;
}

function parseSender(value: unknown): StudioSender | null {
  const sender = record(value);
  if (!sender) return null;
  const name = stringField(sender, "name");
  if (!name) return null;
  const nobleLevel = numberField(sender, "nobleLevel", "noble_level");
  return {
    uid: nullableStringField(sender, "uid"),
    name,
    avatar: nullableStringField(sender, "avatar"),
    ...(nobleLevel === null ? {} : { nobleLevel }),
  };
}

function parseFanBadge(value: unknown): StudioFanBadge | null {
  if (value === null || value === undefined) return null;
  const badge = record(value);
  if (!badge) return null;
  const name = stringField(badge, "name");
  const level = numberField(badge, "level");
  if (!name || level === null) return null;
  const anchorUid = stringField(badge, "anchorUid", "anchor_uid");
  const custom = field(badge, "custom");
  return {
    name,
    level,
    ...(anchorUid ? { anchorUid } : {}),
    ...(typeof custom === "boolean" ? { custom } : {}),
  };
}

export function parseStudioChatEvent(data: unknown, sseId = ""): StudioChatEvent | null {
  const value = record(data);
  if (!value) return null;
  const id = stringField(value, "id") ?? sseId;
  const roomId = stringField(value, "roomId", "room_id");
  const occurredAt = stringField(value, "occurredAt", "occurred_at");
  const content = stringField(value, "content");
  const sender = parseSender(field(value, "sender"));
  if (!id || !roomId || !occurredAt || !content || !sender) return null;
  return {
    eventType: "chat",
    priority: "normal",
    id,
    sourceMessageId: nullableStringField(value, "sourceMessageId", "source_message_id"),
    sourcePushMessageId: nullableStringField(value, "sourcePushMessageId", "source_push_message_id"),
    roomId,
    sessionId: nullableStringField(value, "sessionId", "session_id"),
    occurredAt,
    sender,
    content,
    fanBadge: parseFanBadge(field(value, "fanBadge", "fan_badge")),
  };
}

export function parseStudioGiftEvent(data: unknown, sseId = ""): StudioGiftEvent | null {
  const value = record(data);
  const gift = value ? record(field(value, "gift")) : null;
  const sender = value ? parseSender(field(value, "sender")) : null;
  if (!value || !gift || !sender) return null;
  const id = stringField(value, "id") ?? sseId;
  const occurredAt = stringField(value, "occurredAt", "occurred_at");
  const itemType = numberField(gift, "itemType", "item_type");
  const name = stringField(gift, "name");
  const count = numberField(gift, "count");
  const totalHuyaCoin = numberField(gift, "totalHuyaCoin", "total_huya_coin");
  if (!id || !occurredAt || itemType === null || !name || count === null || totalHuyaCoin === null) return null;
  const paymentId = stringField(value, "paymentId", "payment_id");
  return {
    eventType: "gift",
    priority: "important",
    id,
    ...(paymentId ? { paymentId } : {}),
    occurredAt,
    sender,
    gift: { itemType, name, count, totalHuyaCoin },
  };
}

function parsePaidMessage(value: unknown): StudioPaidMessage | null {
  const item = record(value);
  const payment = item ? record(field(item, "payment")) : null;
  const display = item ? record(field(item, "display")) : null;
  const sender = item ? parseSender(field(item, "sender")) : null;
  if (!item || !payment || !display || !sender) return null;
  const sourceMessageId = stringField(item, "sourceMessageId", "source_message_id");
  const content = stringValueField(item, "content");
  const huyaCoin = numberField(payment, "huyaCoin", "huya_coin");
  const level = numberField(display, "level");
  const totalSec = numberField(display, "totalSec", "total_sec");
  const remainingSec = numberField(display, "remainingSec", "remaining_sec");
  const expireAt = stringField(display, "expireAt", "expire_at");
  if (!sourceMessageId || content === null || huyaCoin === null || level === null || totalSec === null
    || remainingSec === null || !expireAt || !Number.isFinite(Date.parse(expireAt))) return null;
  return {
    sourceMessageId,
    sender,
    target: parseSender(field(item, "target")),
    content,
    payment: { huyaCoin },
    display: { level, totalSec, remainingSec, expireAt },
    priority: "critical",
  };
}

export function parseStudioPaidSnapshot(data: unknown): StudioPaidMessage[] | null {
  const value = record(data);
  if (!value || !Array.isArray(value.items)) return null;
  return value.items.map(parsePaidMessage).filter((item): item is StudioPaidMessage => Boolean(item));
}

export function parseSseJson(value: string): unknown {
  try { return JSON.parse(value); }
  catch { return null; }
}
