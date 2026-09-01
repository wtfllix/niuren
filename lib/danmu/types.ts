export type DanmuScope = "session" | "day" | "7d" | "30d";
export type DanmuInterval = "5m" | "1h";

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

export type DanmuTopMessagesResponse = {
  scope: "day";
  date: string;
  generatedAt: string;
  items: Array<{
    rank: number;
    content: string;
    messageCount: number;
    share: number;
  }>;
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
