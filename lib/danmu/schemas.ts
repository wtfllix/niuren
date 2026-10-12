import { z } from "zod";

const nullableIsoTime = z.string().datetime({ offset: true }).nullable();
const decimalString = z.string().regex(/^\d+$/);

export const upstreamRoomSchema = z.object({
  id: z.uuid(),
  external_room_id: z.string().min(1),
  anchor_name: z.string().min(1),
  runtime_status: z.string().min(1),
  last_checked_at: nullableIsoTime,
  last_message_at: nullableIsoTime,
  metadata: z.object({
    title: z.string().nullable().optional(),
    category: z.string().nullable().optional(),
    liveStatus: z.number().nullable().optional(),
  }).nullable().optional(),
});

export const upstreamRoomsSchema = z.array(upstreamRoomSchema);

export const upstreamRoomLiveStatusSchema = z.object({
  room_id: z.uuid(),
  external_room_id: z.string().min(1),
  status: z.enum(["live", "offline", "unknown"]),
  observed_at: nullableIsoTime,
  valid_until: nullableIsoTime,
  live_started_at: nullableIsoTime,
  live_session_id: z.uuid().nullable().optional(),
  source: z.literal("m.huya.com:HNF_GLOBAL_INIT"),
}).strict().superRefine((value, context) => {
  if (value.status !== "unknown" && (!value.observed_at || !value.valid_until
    || Date.parse(value.valid_until) <= Date.parse(value.observed_at))) {
    context.addIssue({ code: "custom", message: "直播状态缺少有效的观测时间范围" });
  }
});

export const upstreamCountItemSchema = z.object({
  bucket_at: z.string().datetime({ offset: true }),
  message_count: decimalString,
});

export const upstreamCountsSchema = z.array(upstreamCountItemSchema);

export const upstreamTopMessageSchema = z.object({
  rank: decimalString,
  content: z.string(),
  message_count: decimalString,
  share: z.number().min(0),
});

export const upstreamTopMessagesSchema = z.array(upstreamTopMessageSchema);

export const upstreamWindowTopMessagesSchema = z.object({
  room_id: z.uuid(),
  date: z.string(),
  timezone: z.literal("Asia/Shanghai"),
  window: z.literal("10m"),
  as_of: z.string().datetime({ offset: true }),
  generated_at: z.string().datetime({ offset: true }),
  windows: z.array(z.object({
    from: z.string().datetime({ offset: true }),
    to: z.string().datetime({ offset: true }),
    status: z.enum(["data_available", "no_messages_observed", "collection_gap", "raw_data_unavailable"]),
    data_complete: z.boolean().nullable(),
    total_messages: decimalString.nullable(),
    items: z.array(upstreamTopMessageSchema).max(50),
  })).max(144),
});

export const upstreamRealtimeTopMessagesSchema = z.object({
  room_id: z.uuid(),
  as_of: z.string().datetime({ offset: true }),
  generated_at: z.string().datetime({ offset: true }),
  windows: z.array(z.object({
    window: z.enum(["1m", "5m", "10m"]),
    from: z.string().datetime({ offset: true }),
    to: z.string().datetime({ offset: true }),
    total_messages: decimalString,
    data_complete: z.boolean().nullable(),
    items: z.array(upstreamTopMessageSchema),
  })),
});

export const upstreamSessionTopMessagesSchema = z.object({
  room_id: z.uuid(),
  session_id: z.uuid(),
  generated_at: z.string().datetime({ offset: true }),
  session: z.object({
    status: z.string().min(1),
    detected_started_at: z.string().datetime({ offset: true }),
    detected_ended_at: nullableIsoTime,
    platform_started_at: nullableIsoTime,
    platform_ended_at: nullableIsoTime,
    title: z.string().nullable(),
    category: z.string().nullable(),
  }),
  total_messages: decimalString,
  data_complete: z.boolean().nullable(),
  items: z.array(upstreamTopMessageSchema),
});

export const upstreamSessionSchema = z.object({
  id: z.uuid(),
  detected_started_at: z.string().datetime({ offset: true }),
  detected_ended_at: nullableIsoTime,
  platform_started_at: nullableIsoTime,
  platform_ended_at: nullableIsoTime,
  status: z.string().min(1),
  metadata: z.object({
    title: z.string().nullable().optional(),
    category: z.string().nullable().optional(),
    liveStatus: z.number().nullable().optional(),
  }).nullable().optional(),
});

export const upstreamSessionsSchema = z.array(upstreamSessionSchema);

export const upstreamMessageSchema = z.object({
  occurred_at: z.string().datetime({ offset: true }),
  content: z.string().max(1_000),
});

export const upstreamMessagesSchema = z.array(upstreamMessageSchema);

export const upstreamStudioMessageSchema = z.object({
  ingest_id: z.string().min(1),
  room_id: z.string().min(1),
  session_id: z.string().min(1).nullable(),
  occurred_at: z.string().datetime({ offset: true }),
  sender_uid: z.string().min(1).nullable(),
  sender_name: z.string().min(1),
  content: z.string().max(1_000),
  source_message_id: z.string().min(1).nullable().optional(),
  source_push_message_id: z.string().min(1).nullable().optional(),
});

export const upstreamStudioMessagesSchema = z.array(upstreamStudioMessageSchema);

export type UpstreamRoom = z.infer<typeof upstreamRoomSchema>;
export type UpstreamCountItem = z.infer<typeof upstreamCountItemSchema>;
export type UpstreamTopMessage = z.infer<typeof upstreamTopMessageSchema>;
export type UpstreamSession = z.infer<typeof upstreamSessionSchema>;

export function safeDecimalNumber(value: string, field: string) {
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed)) throw new Error(`${field} 超出 JavaScript 安全整数范围`);
  return parsed;
}
