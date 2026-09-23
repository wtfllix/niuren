import type {
  StudioBootstrapResponse,
  StudioConnectionState,
  StudioEvent,
  StudioFeedItem,
  StudioGiftEvent,
  StudioPaidMessage,
  StudioSystemEvent,
} from "@/lib/danmu/studio-types";

export const STUDIO_FEED_CAP = 250;
export const STUDIO_DEDUPE_CAP = 600;
export const STUDIO_GIFT_PRIORITY_MS = 15_000;

export type StudioGiftPriorityItem = { event: StudioGiftEvent; expiresAt: number };

export type StudioState = {
  connection: StudioConnectionState;
  feed: StudioFeedItem[];
  pending: StudioEvent[];
  paidMessages: StudioPaidMessage[];
  acknowledgedPaidMessageIds: string[];
  priorityGifts: StudioGiftPriorityItem[];
  seenKeys: string[];
  paused: boolean;
  readingLocked: boolean;
  lastBusinessEventAt: number | null;
  bootstrap: StudioBootstrapResponse | null;
  bootstrapError: string | null;
};

export type StudioAction =
  | { type: "connection"; state: StudioConnectionState }
  | { type: "event"; event: StudioEvent; receivedAt: number }
  | { type: "paid_snapshot"; items: StudioPaidMessage[]; receivedAt: number }
  | { type: "acknowledge_paid"; sourceMessageId: string }
  | { type: "reset"; at: number }
  | { type: "resync_complete" }
  | { type: "bootstrap"; value: StudioBootstrapResponse }
  | { type: "bootstrap_error"; message: string }
  | { type: "reading_lock"; value: boolean }
  | { type: "pause"; value: boolean }
  | { type: "merge_pending" }
  | { type: "expire"; now: number };

export const initialStudioState: StudioState = {
  connection: "connecting",
  feed: [],
  pending: [],
  paidMessages: [],
  acknowledgedPaidMessageIds: [],
  priorityGifts: [],
  seenKeys: [],
  paused: false,
  readingLocked: false,
  lastBusinessEventAt: null,
  bootstrap: null,
  bootstrapError: null,
};

function eventKeys(event: StudioEvent) {
  return [
    `id:${event.id}`,
    ...(event.eventType === "chat" && event.sourceMessageId ? [`source:${event.sourceMessageId}`] : []),
    ...(event.eventType === "chat" && event.sourcePushMessageId ? [`push:${event.sourcePushMessageId}`] : []),
  ];
}

function containsEvent(items: Array<StudioFeedItem | StudioEvent>, event: StudioEvent) {
  const keys = new Set(eventKeys(event));
  return items.some((item) => item.eventType !== "system" && eventKeys(item).some((key) => keys.has(key)));
}

function capFeed(items: StudioFeedItem[]) {
  if (items.length <= STUDIO_FEED_CAP) return items;
  const result = [...items];
  while (result.length > STUDIO_FEED_CAP) {
    let removeAt = -1;
    for (let index = result.length - 1; index >= 0; index -= 1) {
      if (result[index].eventType === "chat") { removeAt = index; break; }
    }
    result.splice(removeAt >= 0 ? removeAt : result.length - 1, 1);
  }
  return result;
}

function capEvents(items: StudioEvent[]) {
  return capFeed(items) as StudioEvent[];
}

function appendSeen(seen: string[], event: StudioEvent) {
  return [...seen, ...eventKeys(event)].slice(-STUDIO_DEDUPE_CAP);
}

function paidPublishedAt(item: StudioPaidMessage) {
  return Date.parse(item.display.expireAt) - item.display.totalSec * 1_000;
}

function sortPaidMessages(items: StudioPaidMessage[]) {
  return [...items].sort((left, right) => {
    const timeDifference = paidPublishedAt(left) - paidPublishedAt(right);
    return timeDifference || left.sourceMessageId.localeCompare(right.sourceMessageId);
  });
}

function addEvent(state: StudioState, event: StudioEvent, receivedAt: number): StudioState {
  const keys = eventKeys(event);
  if (keys.some((key) => state.seenKeys.includes(key))
    || containsEvent(state.feed, event) || containsEvent(state.pending, event)) return state;
  const hold = state.paused || state.readingLocked;
  return {
    ...state,
    feed: hold ? state.feed : capFeed([event, ...state.feed]),
    pending: hold ? capEvents([event, ...state.pending]) : state.pending,
    priorityGifts: event.eventType === "gift"
      ? [{ event, expiresAt: receivedAt + STUDIO_GIFT_PRIORITY_MS }, ...state.priorityGifts].slice(0, 10)
      : state.priorityGifts,
    seenKeys: appendSeen(state.seenKeys, event),
    lastBusinessEventAt: receivedAt,
  };
}

function mergeBootstrap(state: StudioState, value: StudioBootstrapResponse): StudioState {
  const events = [...state.feed];
  let seen = [...state.seenKeys];
  for (const chat of value.chats) {
    if (containsEvent(events, chat) || containsEvent(state.pending, chat)) continue;
    events.push(chat);
    seen = appendSeen(seen, chat);
  }
  events.sort((left, right) => Date.parse(right.occurredAt) - Date.parse(left.occurredAt));
  return { ...state, feed: capFeed(events), seenKeys: seen, bootstrap: value, bootstrapError: null };
}

export function studioReducer(state: StudioState, action: StudioAction): StudioState {
  switch (action.type) {
    case "connection":
      return { ...state, connection: action.state };
    case "event":
      return addEvent(state, action.event, action.receivedAt);
    case "paid_snapshot": {
      const activeIds = new Set(action.items.map((item) => item.sourceMessageId));
      const acknowledgedPaidMessageIds = state.acknowledgedPaidMessageIds
        .filter((sourceMessageId) => activeIds.has(sourceMessageId));
      const acknowledged = new Set(acknowledgedPaidMessageIds);
      return {
        ...state,
        paidMessages: sortPaidMessages(action.items.filter((item) => !acknowledged.has(item.sourceMessageId))),
        acknowledgedPaidMessageIds,
        lastBusinessEventAt: action.items.length ? action.receivedAt : state.lastBusinessEventAt,
      };
    }
    case "acknowledge_paid":
      return {
        ...state,
        paidMessages: state.paidMessages.filter((item) => item.sourceMessageId !== action.sourceMessageId),
        acknowledgedPaidMessageIds: state.acknowledgedPaidMessageIds.includes(action.sourceMessageId)
          ? state.acknowledgedPaidMessageIds
          : [...state.acknowledgedPaidMessageIds, action.sourceMessageId],
      };
    case "reset": {
      const separator: StudioSystemEvent = {
        eventType: "system",
        id: `reset-${action.at}`,
        occurredAt: new Date(action.at).toISOString(),
        content: "实时流已重新同步",
      };
      return {
        ...state,
        connection: "resyncing",
        feed: capFeed([separator, ...state.feed]),
        seenKeys: [],
      };
    }
    case "resync_complete":
      return { ...state, connection: state.connection === "resyncing" ? "open" : state.connection };
    case "bootstrap":
      return mergeBootstrap(state, action.value);
    case "bootstrap_error":
      return { ...state, bootstrapError: action.message };
    case "reading_lock":
      return state.readingLocked === action.value ? state : { ...state, readingLocked: action.value };
    case "pause":
      return state.paused === action.value ? state : { ...state, paused: action.value };
    case "merge_pending":
      return { ...state, feed: capFeed([...state.pending, ...state.feed]), pending: [] };
    case "expire":
      return {
        ...state,
        priorityGifts: state.priorityGifts.filter((item) => item.expiresAt > action.now),
        paidMessages: state.paidMessages.filter((item) => Date.parse(item.display.expireAt) > action.now),
      };
  }
}
