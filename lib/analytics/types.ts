import type { AnalyticsDateRange, AnalyticsRangeKey } from "./time";

export type AnalyticsStatus = "ok" | "partial" | "unsupported";

export type AnalyticsSeriesPoint = { date: string; value: number };

export type AnalyticsSeries = {
  key: string;
  label: string;
  unit: string;
  points: AnalyticsSeriesPoint[];
};

export type AnalyticsDetail = {
  label: string;
  value: string | number;
  unit?: string;
  note?: string;
};

export type AnalyticsCard = {
  key: string;
  title: string;
  eyebrow: string;
  status: AnalyticsStatus;
  primary: { label: string; value: number | string | null; unit: string } | null;
  secondary: Array<{ label: string; value: string | number | null; unit?: string }>;
  details: AnalyticsDetail[];
  series: AnalyticsSeries[];
  note: string;
};

export type AnalyticsGroup = {
  key: string;
  title: string;
  description: string;
  cards: AnalyticsCard[];
};

export type AnalyticsKpi = {
  key: string;
  label: string;
  value: number | null;
  unit: string;
  note: string;
  status: AnalyticsStatus;
};

export type AnalyticsPayload = {
  generatedAt: string;
  timezone: "Asia/Shanghai";
  range: AnalyticsDateRange;
  kpis: AnalyticsKpi[];
  groups: AnalyticsGroup[];
  warnings: string[];
};

export type CompanionAuthorityView = {
  status: "live" | "offline" | "unknown";
  observedAt: string | null;
  validUntil: string | null;
  liveSessionId: string | null;
};

export type CompanionCurrent = {
  activeUsers: number;
  activeSessions: number;
  liveSessionUsers: number | null;
  eligibleUsers: number | null;
  pausedUsers: number;
  unknownUsers: number;
  issuedUsers: number;
  issuedPoints: number;
  issuedWindowSeconds: number;
  themes: Array<{ id: string; name: string; users: number }>;
};

export type AnalyticsLivePayload = {
  generatedAt: string;
  timezone: "Asia/Shanghai";
  range: AnalyticsRangeKey;
  authority: Omit<CompanionAuthorityView, "liveSessionId">;
  current: CompanionCurrent;
  eligibleKpi: number | null;
  warnings: string[];
};

export type CompanionToday = {
  activeUsers: number;
  openedUsers: number;
  sessions: number;
  seconds: number;
  points: number;
  issuedPoints: number;
  averageSeconds: number | null;
  capUsers: number | null;
};

export type CompanionSeries = {
  users: AnalyticsSeriesPoint[];
  seconds: AnalyticsSeriesPoint[];
  points: AnalyticsSeriesPoint[];
  issuedPoints: AnalyticsSeriesPoint[];
  sessions: AnalyticsSeriesPoint[];
};

export type CompanionSection = {
  authority: Omit<CompanionAuthorityView, "liveSessionId">;
  current: CompanionCurrent;
  today: CompanionToday;
  range: {
    users: number;
    sessions: number;
    seconds: number;
    points: number;
    issuedPoints: number;
    averageSeconds: number | null;
  };
  series: CompanionSeries;
  themes: Array<{ id: string; name: string; users: number }>;
};
