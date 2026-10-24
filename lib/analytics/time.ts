import { getShanghaiDateString } from "@/lib/account-checkin-time";

export const ANALYTICS_TIME_ZONE = "Asia/Shanghai" as const;

export type AnalyticsRangeKey = "today" | "7d" | "30d";

export type AnalyticsDateRange = {
  key: AnalyticsRangeKey;
  label: string;
  days: number;
  startDate: string;
  endDate: string;
  dates: string[];
};

const RANGE_DAYS: Record<AnalyticsRangeKey, number> = {
  today: 1,
  "7d": 7,
  "30d": 30,
};

const RANGE_LABELS: Record<AnalyticsRangeKey, string> = {
  today: "今日",
  "7d": "最近 7 天",
  "30d": "最近 30 天",
};

export function parseAnalyticsRange(value: string | null): AnalyticsRangeKey {
  return value === "7d" || value === "30d" ? value : "today";
}

export function shanghaiToday(now: Date = new Date()) {
  return getShanghaiDateString(now);
}

function parseDateParts(date: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) throw new Error("日期无效。");
  const value = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  if (!Number.isFinite(value)) throw new Error("日期无效。");
  return value;
}

export function addDays(date: string, delta: number) {
  const next = new Date(parseDateParts(date) + delta * 86_400_000);
  return next.toISOString().slice(0, 10);
}

export function analyticsDateRange(range: AnalyticsRangeKey, today = shanghaiToday()): AnalyticsDateRange {
  const days = RANGE_DAYS[range];
  const startDate = addDays(today, -(days - 1));
  return {
    key: range,
    label: RANGE_LABELS[range],
    days,
    startDate,
    endDate: today,
    dates: Array.from({ length: days }, (_, index) => addDays(startDate, index)),
  };
}

/** Fill a sparse date series so charts never invent values for missing rows. */
export function fillSeries<T extends { date: string }>(rows: T[], dates: string[], value: (row: T) => number = () => 0) {
  const byDate = new Map(rows.map((row) => [row.date, row]));
  return dates.map((date) => ({ date, value: byDate.has(date) ? value(byDate.get(date)!) : 0 }));
}
