import type { DanmuInterval, DanmuScope } from "@/lib/danmu/types";

const SHANGHAI_OFFSET_MS = 8 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const FIVE_MINUTES_MS = 5 * 60 * 1000;

function shanghaiDayStart(now: Date) {
  const shifted = new Date(now.getTime() + SHANGHAI_OFFSET_MS);
  return new Date(Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate()) - SHANGHAI_OFFSET_MS);
}

export function shanghaiDate(now: Date) {
  const shifted = new Date(now.getTime() + SHANGHAI_OFFSET_MS);
  return [
    shifted.getUTCFullYear(),
    String(shifted.getUTCMonth() + 1).padStart(2, "0"),
    String(shifted.getUTCDate()).padStart(2, "0"),
  ].join("-");
}

export function validDanmuDate(value: string, now = new Date()) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
    && value <= shanghaiDate(now);
}

export function danmuDayWindows(date: string, now = new Date()) {
  if (!validDanmuDate(date, now)) throw new Error("日期无效。");
  const start = new Date(`${date}T00:00:00+08:00`).getTime();
  const count = Math.min(144, Math.floor((now.getTime() - start) / 600_000));
  return Array.from({ length: count }, (_, index) => ({
    index,
    from: new Date(start + index * 600_000).toISOString(),
    to: new Date(start + (index + 1) * 600_000).toISOString(),
  }));
}

export function parseDanmuScope(value: string | null): DanmuScope {
  if (value === "session" || value === "3d" || value === "7d" || value === "30d") return value;
  return "day";
}

export function createDanmuRange(scope: Exclude<DanmuScope, "session">, now = new Date()) {
  const today = shanghaiDayStart(now);
  const days = scope === "30d" ? 30 : scope === "7d" ? 7 : scope === "3d" ? 3 : 1;
  const from = new Date(today.getTime() - (days - 1) * DAY_MS);
  return {
    from,
    to: now,
    interval: (scope === "day" ? "5m" : scope === "3d" || scope === "7d" ? "1m" : "1h") as DanmuInterval,
  };
}

export function createSessionRange(startedAt: string, endedAt: string | null, now = new Date()) {
  const rawFrom = new Date(startedAt);
  const to = endedAt ? new Date(endedAt) : now;
  if (!Number.isFinite(rawFrom.getTime()) || !Number.isFinite(to.getTime()) || rawFrom >= to) {
    throw new Error("直播场次时间范围无效");
  }
  const from = new Date(Math.floor(rawFrom.getTime() / FIVE_MINUTES_MS) * FIVE_MINUTES_MS);
  return { from, to, interval: "5m" as const };
}
