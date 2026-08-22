import "server-only";
import type { NextRequest } from "next/server";
import { siteConfig } from "@/lib/site";

declare global {
  var niurenRatingRateLimits: Map<string, { count: number; startedAt: number }> | undefined;
}

const limits = global.niurenRatingRateLimits ?? new Map<string, { count: number; startedAt: number }>();
global.niurenRatingRateLimits = limits;

export function ratingRequestIp(request: NextRequest) {
  return (
    request.headers.get("cf-connecting-ip")
    ?? request.headers.get("x-real-ip")
    ?? "unknown"
  ).slice(0, 80);
}

export function allowRatingWrite(key: string, limit = 20, windowMs = 60_000) {
  const now = Date.now();
  const current = limits.get(key);
  if (!current || now - current.startedAt >= windowMs) {
    limits.set(key, { count: 1, startedAt: now });
    return true;
  }
  if (current.count >= limit) return false;
  current.count += 1;
  if (limits.size > 5_000) {
    for (const [bucketKey, bucket] of limits) {
      if (now - bucket.startedAt >= windowMs) limits.delete(bucketKey);
    }
  }
  return true;
}

export function validRatingOrigin(request: NextRequest) {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  const allowed = new Set([new URL(siteConfig.url).origin, request.nextUrl.origin]);
  return allowed.has(origin);
}
