export const AUDIT_API = "/api/v1/danmu/audit";
export const AUDIT_LOGIN = "/danmu/audit/login";
export const AUDIT_HISTORY_SIZE = 50;
export const AUDIT_HOT_LIMIT = 50;
export const AUDIT_UID_MAX = 128;
export const AUDIT_SENDER_NAME_MAX = 128;
export const AUDIT_KEYWORD_MAX = 8192;

export type AuditWindow = "10s" | "30s";
export type AuditFilters = { uid: string; keyword: string; senderName?: string };
export type AuditOrder = "asc" | "desc";
export type AuditTimeRange = { from: string; to: string };
export type AuditHistoryScope = { order: AuditOrder } & ({ dayOffset: number } | { date: string } | { range: AuditTimeRange });
export type AuditCursor = { occurred_at: string; ingest_id: string };
export type AuditMessage = AuditCursor & { sender_uid: string | null; sender_name: string; content: string };
export type AuditHistory = {
  messages: AuditMessage[];
  snapshot: string;
  next: AuditCursor | null;
  range: AuditTimeRange;
  olderDay: string | null;
};

export type AuditHot = {
  window: AuditWindow;
  threshold: number;
  window_start: string;
  window_end: string;
  generated_at: string;
  total_messages: number;
  users_truncated: boolean;
  contents_truncated: boolean;
  high_frequency_users: { sender_uid: string; count: number; last_occurred_at: string }[];
  high_frequency_contents: { content: string; count: number; unique_sender_count: number; last_occurred_at: string }[];
};
