"use client";

export const ACCOUNT_STATE_CHANGED_EVENT = "niuren:account-state-changed";

const SHORT_DEDUPE_WINDOW_MS = 1_500;

let inFlight: Promise<unknown> | null = null;
let cachedValue: unknown = null;
let cachedAt = 0;
let cacheGeneration = 0;

/**
 * Client-only request deduplication for GET /api/account.
 * Coalesces simultaneous mount requests (e.g. Header AccountEntry, HomeLoginPrompt,
 * and HomeAccountProvider) into a single network request without sharing state
 * across users or caching on the server.
 */
export async function fetchAccountState<T = unknown>({
  force = false,
}: {
  force?: boolean;
} = {}): Promise<T> {
  const now = Date.now();
  if (!force) {
    if (inFlight) return inFlight as Promise<T>;
    if (cachedValue !== null && now - cachedAt < SHORT_DEDUPE_WINDOW_MS) {
      return cachedValue as T;
    }
  }

  const requestGeneration = cacheGeneration;
  const request = fetch("/api/account", { cache: "no-store" })
    .then(async (response) => {
      const data = await response.json();
      if (!response.ok) {
        const error = new Error(
          data.error?.message || data.error || data.message || "操作失败，请稍后重试。",
        );
        Object.assign(error, { retryAfter: Number(response.headers.get("retry-after") || 0) });
        throw error;
      }
      if (requestGeneration === cacheGeneration) {
        cachedValue = data;
        cachedAt = Date.now();
      }
      return data as T;
    })
    .finally(() => {
      if (inFlight === request) {
        inFlight = null;
      }
    });

  inFlight = request;
  return request;
}

export function invalidateAccountCache() {
  cacheGeneration += 1;
  inFlight = null;
  cachedValue = null;
  cachedAt = 0;
}

export function notifyAccountStateChanged() {
  invalidateAccountCache();
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(ACCOUNT_STATE_CHANGED_EVENT));
  }
}
