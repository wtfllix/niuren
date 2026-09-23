export type StudioConnectionState =
  | "connecting"
  | "open"
  | "reconnecting"
  | "resyncing"
  | "offline";

export type StudioPriority = "normal" | "important" | "critical";

export type StudioSender = {
  uid: string | null;
  name: string;
  avatar: string | null;
  nobleLevel?: number;
};

export type StudioFanBadge = {
  anchorUid?: string;
  name: string;
  level: number;
  custom?: boolean;
};

export type StudioChatEvent = {
  eventType: "chat";
  priority: "normal";
  id: string;
  sourceMessageId: string | null;
  sourcePushMessageId: string | null;
  roomId: string;
  sessionId: string | null;
  occurredAt: string;
  sender: StudioSender;
  content: string;
  fanBadge: StudioFanBadge | null;
};

export type StudioGiftEvent = {
  eventType: "gift";
  priority: "important";
  id: string;
  paymentId?: string;
  occurredAt: string;
  sender: StudioSender;
  gift: {
    itemType: number;
    name: string;
    count: number;
    totalHuyaCoin: number;
  };
};

export type StudioEvent = StudioChatEvent | StudioGiftEvent;

export type StudioPaidMessage = {
  sourceMessageId: string;
  sender: StudioSender;
  target: StudioSender | null;
  content: string;
  payment: {
    huyaCoin: number;
  };
  display: {
    level: number;
    totalSec: number;
    remainingSec: number;
    expireAt: string;
  };
  priority: "critical";
};

export type StudioSystemEvent = {
  eventType: "system";
  id: string;
  occurredAt: string;
  content: string;
};

export type StudioFeedItem = StudioEvent | StudioSystemEvent;

export type StudioBootstrapResponse = {
  generatedAt: string;
  room: {
    roomId: string;
    anchorName: string;
    liveStatus: "live" | "offline" | "unknown";
    collectorStatus: "listening" | "idle" | "degraded";
    title: string | null;
    category: string | null;
    lastMessageAt: string | null;
  };
  session: {
    status: "active" | "completed" | "unknown";
    startedAt: string;
    endedAt: string | null;
    title: string | null;
  } | null;
  messageCount: number | null;
  chats: StudioChatEvent[];
};
