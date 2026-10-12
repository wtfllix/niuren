export type DanmuScope = "session" | "day" | "3d" | "7d" | "30d";
export type DanmuInterval = "1m" | "5m" | "1h";

export type DanmuRoomLiveStatus = {
  roomId: string;
  externalRoomId: string;
  status: "live" | "offline" | "unknown";
  observedAt: string | null;
  validUntil: string | null;
  liveStartedAt: string | null;
  liveSessionId?: string | null;
  source: "m.huya.com:HNF_GLOBAL_INIT";
};

export type DanmuLiveResponse = {
  enabled: true;
  testMode: boolean;
  generatedAt: string;
  room: {
    roomId: string;
    anchorName: string;
    liveStatus: "live" | "offline" | "unknown";
    collectorStatus: "listening" | "idle" | "degraded";
    title: string | null;
    category: string | null;
    lastCheckedAt: string | null;
    lastMessageAt: string | null;
  };
};

export type DanmuCountItem = {
  bucketAt: string;
  messageCount: number;
};

export type DanmuCountsResponse = {
  scope: DanmuScope;
  from: string;
  to: string;
  interval: DanmuInterval;
  generatedAt: string;
  dataComplete: null;
  items: DanmuCountItem[];
  summary: {
    messageCount: number;
    uniqueSenders: null;
    activeSessionCount: null;
    peak: DanmuCountItem | null;
  };
};

export type DanmuTopItem = {
  rank: number;
  content: string;
  messageCount: number;
  share: number;
};

export type DanmuTopMessagesResponse = {
  scope: "session" | "day";
  date: string | null;
  session: {
    status: "active" | "completed" | "unknown";
    startedAt: string;
    endedAt: string | null;
    title: string | null;
  } | null;
  generatedAt: string;
  dataComplete: boolean | null;
  items: DanmuTopItem[];
};

export type DanmuDayTopMessagesResponse = DanmuTopMessagesResponse & {
  scope: "day";
  date: string;
  session: null;
};

export type DanmuSessionTopMessagesResponse = DanmuTopMessagesResponse & {
  scope: "session";
  date: null;
  session: NonNullable<DanmuTopMessagesResponse["session"]>;
};

export type DanmuRealtimeTopMessagesResponse = {
  asOf: string;
  generatedAt: string;
  windows: Array<{
    window: "1m" | "5m" | "10m";
    from: string;
    to: string;
    totalMessages: number;
    dataComplete: boolean | null;
    items: Array<{
      rank: number;
      content: string;
      messageCount: number;
      share: number;
    }>;
  }>;
};

export type DanmuSessionsResponse = {
  generatedAt: string;
  items: Array<{
    status: "active" | "completed" | "unknown";
    startedAt: string;
    endedAt: string | null;
    title: string | null;
    category: string | null;
  }>;
};

export type DanmuRecentMessagesResponse = {
  generatedAt: string;
  items: Array<{
    occurredAt: string;
    content: string;
  }>;
};

export type DanmuApiErrorResponse = {
  error: {
    code: string;
    message: string;
  };
};
