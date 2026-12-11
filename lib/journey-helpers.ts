import { formatDate } from "@/lib/format";
import type { ResolvedTimelineEvent } from "@/lib/timeline-events";
import type { Video } from "@/lib/types";

export function formatChapterNumber(index: number): string {
  return String(Math.max(1, index + 1)).padStart(2, "0");
}

export function formatEventDateRange(date: string, endDate?: string): string {
  if (endDate && endDate !== date) {
    return `${formatDate(date)} — ${formatDate(endDate)}`;
  }
  return formatDate(date);
}

/**
 * 拆解事件简介为自然段落。
 * 若简介与标题完全一致（例如早期事件仅填了标题占位），则自然隐藏，不重复渲染或编造导语。
 */
export function extractEventSummaryParagraphs(summary: string, title?: string): string[] {
  const normalizedSummary = summary.trim();
  if (!normalizedSummary) return [];
  if (title && normalizedSummary === title.trim()) return [];
  return normalizedSummary
    .split(/\r?\n/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean);
}

export function resolveInitialChapterIndex(
  events: readonly Pick<ResolvedTimelineEvent, "id">[],
  eventIdParam: string | null | undefined,
): number {
  if (!events.length || !eventIdParam) return 0;
  const matchedIndex = events.findIndex((event) => event.id === eventIdParam);
  return matchedIndex >= 0 ? matchedIndex : 0;
}

export function computeJourneyYearBounds(
  events: readonly Pick<ResolvedTimelineEvent, "date">[],
): { startYear: string; endYear: string } {
  if (!events.length) {
    return { startYear: "", endYear: "" };
  }
  const startYear = events[0].date.slice(0, 4);
  const endYear = events[events.length - 1].date.slice(0, 4);
  return { startYear, endYear };
}

export function sortEventVideos(videos: readonly Video[]): Video[] {
  return [...videos].sort((a, b) => a.date.localeCompare(b.date));
}

export type JourneyYearGroup = {
  year: string;
  items: Array<{
    event: ResolvedTimelineEvent;
    index: number;
  }>;
};

export function groupEventsByYear(
  events: readonly ResolvedTimelineEvent[],
): JourneyYearGroup[] {
  const groups: JourneyYearGroup[] = [];
  for (let index = 0; index < events.length; index += 1) {
    const event = events[index];
    const year = event.date.slice(0, 4);
    const current = groups[groups.length - 1];
    if (current && current.year === year) {
      current.items.push({ event, index });
    } else {
      groups.push({ year, items: [{ event, index }] });
    }
  }
  return groups;
}
