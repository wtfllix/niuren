import type { DanmuCountItem, DanmuCountsResponse } from "@/lib/danmu/types";

export const ACTIVE_SEGMENT_GAP_MINUTES = 20;
export const SEGMENT_PADDING_BEFORE_MINUTES = 5;
export const SEGMENT_PADDING_AFTER_MINUTES = 5;

const MINUTES_PER_DAY = 1440;
const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;
const shanghaiParts = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Shanghai",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

export type DanmuMinuteCount = {
  minuteOfDay: number;
  messageCount: number;
};

export type DanmuRadarDay = {
  dateKey: string;
  minutes: DanmuMinuteCount[];
  segments: DanmuActiveSegment[];
};

export type DanmuActiveSegment = {
  startMinute: number;
  endMinute: number;
  totalCount: number;
};

function getShanghaiMinute(value: string) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return null;
  const parts = Object.fromEntries(shanghaiParts.formatToParts(date).map((part) => [part.type, part.value]));
  return {
    dateKey: `${parts.year}-${parts.month}-${parts.day}`,
    minuteOfDay: Number(parts.hour) * 60 + Number(parts.minute),
  };
}

export function groupMessagesByShanghaiDate(items: DanmuCountItem[]) {
  const grouped = new Map<string, DanmuMinuteCount[]>();
  for (const item of items) {
    const bucket = getShanghaiMinute(item.bucketAt);
    if (!bucket) continue;
    const day = grouped.get(bucket.dateKey) ?? [];
    day.push({ minuteOfDay: bucket.minuteOfDay, messageCount: item.messageCount });
    grouped.set(bucket.dateKey, day);
  }
  return grouped;
}

export function fillMinuteSeries(items: DanmuMinuteCount[], minuteCount: number): DanmuMinuteCount[] {
  const counts = new Map<number, number>();
  for (const item of items) {
    if (item.minuteOfDay >= 0 && item.minuteOfDay < minuteCount) {
      counts.set(item.minuteOfDay, (counts.get(item.minuteOfDay) ?? 0) + item.messageCount);
    }
  }
  return Array.from({ length: minuteCount }, (_, minuteOfDay) => ({
    minuteOfDay,
    messageCount: counts.get(minuteOfDay) ?? 0,
  }));
}

export function detectActiveSegments(minutes: DanmuMinuteCount[]): DanmuActiveSegment[] {
  const activeMinutes = minutes.filter((minute) => minute.messageCount > 0);
  if (!activeMinutes.length) return [];
  const lastAvailableMinute = minutes.at(-1)?.minuteOfDay ?? 0;
  const rawSegments: Array<{ first: number; last: number }> = [];
  for (const minute of activeMinutes) {
    const previous = rawSegments.at(-1);
    if (previous && minute.minuteOfDay - previous.last - 1 <= ACTIVE_SEGMENT_GAP_MINUTES) {
      previous.last = minute.minuteOfDay;
    } else {
      rawSegments.push({ first: minute.minuteOfDay, last: minute.minuteOfDay });
    }
  }
  return rawSegments.map(({ first, last }) => {
    const startMinute = Math.max(0, first - SEGMENT_PADDING_BEFORE_MINUTES);
    const endMinute = Math.min(lastAvailableMinute, 1439, last + SEGMENT_PADDING_AFTER_MINUTES);
    return {
      startMinute,
      endMinute,
      totalCount: minutes.slice(startMinute, endMinute + 1).reduce((total, minute) => total + minute.messageCount, 0),
    };
  });
}

// Keep the busiest original minute in each display bucket, plus the true endpoints.
// Pointer readouts always use the untouched minute series.
export function downsampleForDisplay(minutes: DanmuMinuteCount[], maxBuckets: number): DanmuMinuteCount[] {
  if (minutes.length <= maxBuckets || minutes.length <= 2) return minutes;
  const bucketSize = Math.ceil(minutes.length / Math.max(1, maxBuckets));
  const result: DanmuMinuteCount[] = [minutes[0]];
  for (let start = 0; start < minutes.length; start += bucketSize) {
    let peak = minutes[start];
    for (let index = start + 1; index < Math.min(minutes.length, start + bucketSize); index++) {
      if (minutes[index].messageCount > peak.messageCount) peak = minutes[index];
    }
    if (peak.minuteOfDay !== result.at(-1)?.minuteOfDay) result.push(peak);
  }
  const last = minutes.at(-1);
  if (last && last.minuteOfDay !== result.at(-1)?.minuteOfDay) result.push(last);
  return result;
}

export function getMinuteAtPointerPosition(minutes: DanmuMinuteCount[], clientX: number, left: number, width: number) {
  if (!minutes.length || width <= 0) return null;
  const offset = Math.max(0, Math.min(minutes.length - 1, Math.floor((clientX - left) / width * minutes.length)));
  return minutes[offset];
}

export function getNiceYAxisMax(maxValue: number) {
  if (!Number.isFinite(maxValue) || maxValue <= 0) return 10;
  const step = maxValue <= 50 ? 10
    : maxValue <= 150 ? 25
      : maxValue <= 500 ? 50
        : maxValue <= 1000 ? 100
          : 10 ** Math.max(0, Math.floor(Math.log10(maxValue)) - 1);
  const rounded = Math.ceil(maxValue / step) * step;
  return rounded === maxValue ? rounded + step : rounded;
}

export function getYAxisTicks(yMax: number) {
  if (!Number.isFinite(yMax) || yMax <= 0) return [0];
  const roughStep = yMax / 4;
  const magnitude = 10 ** Math.floor(Math.log10(roughStep));
  const step = [1, 2, 2.5, 5, 10].map((value) => value * magnitude).find((value) => value >= roughStep) ?? 10 * magnitude;
  const ticks = [0];
  for (let value = step; value < yMax; value += step) ticks.push(value);
  ticks.push(yMax);
  return ticks;
}

export function scaleDanmuCountToY(messageCount: number, yMax: number, plotTop: number, plotBottom: number) {
  return plotBottom - messageCount / Math.max(1, yMax) * (plotBottom - plotTop);
}

export function createDanmuRadarDays(data: DanmuCountsResponse): DanmuRadarDay[] {
  const fromMs = new Date(data.from).getTime();
  const toMs = new Date(data.to).getTime();
  if (!Number.isFinite(fromMs) || !Number.isFinite(toMs) || toMs <= fromMs) return [];
  const grouped = groupMessagesByShanghaiDate(data.items);
  const days: DanmuRadarDay[] = [];
  for (let startMs = fromMs; startMs < toMs && days.length < 3; startMs += DAY_MS) {
    const dateKey = getShanghaiMinute(new Date(startMs).toISOString())?.dateKey;
    if (!dateKey) continue;
    const minuteCount = Math.min(MINUTES_PER_DAY, Math.max(0, Math.ceil((toMs - startMs) / MINUTE_MS)));
    const minutes = fillMinuteSeries(grouped.get(dateKey) ?? [], minuteCount);
    days.push({
      dateKey,
      minutes,
      segments: detectActiveSegments(minutes),
    });
  }
  return days.reverse();
}
