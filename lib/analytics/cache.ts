import "server-only";
import type { AnalyticsPayload } from "./types";

type Entry = { expiresAt: number; payload: AnalyticsPayload };

const TTL_MS = 55_000;
const MAX_ENTRIES = 12;
const entries = new Map<string, Entry>();

export function cachedAnalyticsPayload(key: string): AnalyticsPayload | null {
  const entry = entries.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    entries.delete(key);
    return null;
  }
  return entry.payload;
}

export function cacheAnalyticsPayload(key: string, payload: AnalyticsPayload) {
  if (entries.size >= MAX_ENTRIES) {
    const oldest = entries.keys().next().value;
    if (oldest) entries.delete(oldest);
  }
  entries.set(key, { expiresAt: Date.now() + TTL_MS, payload });
}

export function clearAnalyticsCache() {
  entries.clear();
}
