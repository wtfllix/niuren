import "server-only";
import { CompanionError } from "./config";

type Bucket = { count: number; until: number };
declare global {
  var niurenCompanionLimits: Map<string, Bucket> | undefined;
  var niurenCompanionLimitSweepAt: number | undefined;
}
const buckets = global.niurenCompanionLimits ??= new Map<string, Bucket>();
const WINDOW_MS = 60_000;
const MAX_BUCKETS = 10_000;
const USER_LIMITS = { create: 30, heartbeat: 180, end: 60 } as const;
const IP_LIMIT = 600;

export function consumeCompanionLimit(action: keyof typeof USER_LIMITS, userId: string, ip: string) {
  const now = Date.now();
  // In-memory protection only; billing correctness belongs to the database.
  if (now - (global.niurenCompanionLimitSweepAt ?? 0) >= WINDOW_MS || buckets.size >= MAX_BUCKETS) {
    for (const [key, value] of buckets) if (value.until <= now) buckets.delete(key);
    global.niurenCompanionLimitSweepAt = now;
  }
  const rules = [[`${action}:user:${userId}`, USER_LIMITS[action]], [`ip:${ip.slice(0, 80)}`, IP_LIMIT]] as const;
  for (const [key, maximum] of rules) {
    const previous = buckets.get(key);
    const bucket = previous && previous.until > now ? previous : undefined;
    if (bucket && bucket.count >= maximum) {
      throw new CompanionError("陪伴请求过于频繁，请稍后重试。", 429, "COMPANION_RATE_LIMITED");
    }
    if (!bucket && buckets.size >= MAX_BUCKETS) throw new CompanionError("陪伴请求繁忙，请稍后重试。", 429, "COMPANION_RATE_LIMITED");
  }
  for (const [key] of rules) {
    const previous = buckets.get(key);
    const bucket = previous && previous.until > now ? previous : { count: 0, until: now + WINDOW_MS };
    bucket.count++;
    buckets.set(key, bucket);
  }
}
