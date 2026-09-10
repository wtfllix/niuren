import "server-only";
import type { NextRequest } from "next/server";
import { siteConfig } from "@/lib/site";

declare global {
  var niurenRatingRateLimits: Map<string, RateLimitBucket> | undefined;
  var niurenRatingRateLimitLastSweep: number | undefined;
}

type RateLimitBucket = { count: number; startedAt: number; windowMs: number };

const MAX_BUCKETS = 10_000;
const SWEEP_INTERVAL_MS = 60_000;
const limits = global.niurenRatingRateLimits ?? new Map<string, RateLimitBucket>();
global.niurenRatingRateLimits = limits;
global.niurenRatingRateLimitLastSweep ??= 0;

function sweepExpiredBuckets(now: number, force = false) {
  const lastSweep = global.niurenRatingRateLimitLastSweep ?? 0;
  if (!force && now - lastSweep < SWEEP_INTERVAL_MS) return;
  for (const [bucketKey, bucket] of limits) {
    if (now - bucket.startedAt >= bucket.windowMs) limits.delete(bucketKey);
  }
  global.niurenRatingRateLimitLastSweep = now;
}

export function ratingRequestIp(request: NextRequest) {
  return (
    request.headers.get("x-real-ip")
    ?? "unknown"
  ).slice(0, 80);
}

export function allowRatingWrite(key: string, limit = 20, windowMs = 60_000) {
  const now = Date.now();
  sweepExpiredBuckets(now, limits.size >= MAX_BUCKETS);
  const current = limits.get(key);
  if (!current || now - current.startedAt >= windowMs) {
    if (!current && limits.size >= MAX_BUCKETS) return false;
    limits.set(key, { count: 1, startedAt: now, windowMs });
    return true;
  }
  if (current.count >= limit) return false;
  current.count += 1;
  return true;
}

export function validRatingOrigin(request: NextRequest) {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  const allowed = new Set([new URL(siteConfig.url).origin]);
  if (process.env.NODE_ENV !== "production") {
    allowed.add(request.nextUrl.origin);
    const requestHost = request.headers.get("host");
    try {
      const originUrl = new URL(origin);
      if (requestHost && originUrl.protocol === request.nextUrl.protocol && originUrl.host === requestHost) return true;
    } catch {
      return false;
    }
    for (const allowedOrigin of [...allowed]) {
      const loopback = new URL(allowedOrigin);
      if (loopback.hostname === "localhost") loopback.hostname = "127.0.0.1";
      else if (loopback.hostname === "127.0.0.1") loopback.hostname = "localhost";
      else continue;
      allowed.add(loopback.origin);
    }
  }
  return allowed.has(origin);
}
