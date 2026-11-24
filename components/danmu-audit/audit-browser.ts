import { useSyncExternalStore } from "react";

const subscribeHydration = () => () => {};

export function useAuditHydrated() {
  return useSyncExternalStore(subscribeHydration, () => true, () => false);
}

export class AuditRequestError extends Error {
  constructor(readonly status: number, message: string, readonly retryAfter: string | null) {
    super(message);
  }
}

export async function auditRequest<T>(url: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(url, { ...options, cache: "no-store", credentials: "same-origin" });
  if (!response.ok) {
    const data = await response.json().catch(() => null) as { error?: string } | null;
    const timedOut = response.status === 504 || response.status === 524;
    const fallback = timedOut ? "请求超时，请稍后重试。" : "请求失败，请稍后重试。";
    const message = typeof data?.error === "string" ? data.error : fallback;
    throw new AuditRequestError(response.status, message, response.headers.get("Retry-After"));
  }
  return response.json() as Promise<T>;
}

const beijingTime = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
});

export function formatAuditTime(timestamp: string) {
  return beijingTime.format(new Date(timestamp));
}
