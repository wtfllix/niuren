import type { Video } from "@/lib/types";

const BEIJING_OFFSET_MS = 8 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const WEEK_MS = 7 * DAY_MS;
// 2024-01-01 is a Monday (UTC 00:00); used as fixed epoch for Beijing week numbering.
const EPOCH_MONDAY_UTC_MS = Date.UTC(2024, 0, 1);

export type WeeklyPickVideo = Pick<
  Video,
  "id" | "bvid" | "title" | "date" | "bilibiliUrl" | "coverImage" | "sourceLabel"
> & {
  coverImage: string;
};

export type WeeklyPickResult = {
  weekKey: string;
  video: WeeklyPickVideo;
};

function formatUtcDate(date: Date): string {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function getBeijingMondayUtcMs(now: Date = new Date()): number {
  const bjDate = new Date(now.getTime() + BEIJING_OFFSET_MS);
  const dayOfWeek = bjDate.getUTCDay(); // 0 = Sun, 1 = Mon, ..., 6 = Sat
  const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
  return Date.UTC(
    bjDate.getUTCFullYear(),
    bjDate.getUTCMonth(),
    bjDate.getUTCDate() + diffToMonday,
  );
}

/**
 * Returns the Beijing (UTC+8) Monday date string (`YYYY-MM-DD`) for the week
 * containing `now`. Flips at Monday 00:00:00 Asia/Shanghai.
 */
export function getBeijingWeekKey(now: Date = new Date()): string {
  return formatUtcDate(new Date(getBeijingMondayUtcMs(now)));
}

/**
 * Returns a monotonic integer week index in Asia/Shanghai time (Monday 00:00).
 */
export function getBeijingWeekIndex(now: Date = new Date()): number {
  return Math.floor((getBeijingMondayUtcMs(now) - EPOCH_MONDAY_UTC_MS) / WEEK_MS);
}

/**
 * Returns the UTC timestamp (ms) of the next Beijing Monday 00:00:00 after `now`.
 */
export function getNextBeijingMondayMs(now: Date = new Date()): number {
  const thisMondayUtcMs = getBeijingMondayUtcMs(now) - BEIJING_OFFSET_MS;
  return thisMondayUtcMs + WEEK_MS;
}

export function isEligibleWeeklyVideo(video: Video): video is WeeklyPickVideo {
  if (!video.title?.trim()) return false;
  if (!video.coverImage || !video.coverImage.startsWith("/images/")) return false;
  try {
    const parsed = new URL(video.bilibiliUrl);
    if (parsed.protocol !== "https:") return false;
    if (parsed.hostname !== "bilibili.com" && !parsed.hostname.endsWith(".bilibili.com")) return false;
  } catch {
    return false;
  }
  return true;
}

/**
 * Deterministic 32-bit FNV-1a hash with final avalanche mixing.
 */
function stableHash(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  hash ^= hash >>> 16;
  hash = Math.imul(hash, 0x85ebca6b);
  hash ^= hash >>> 13;
  hash = Math.imul(hash, 0xc2b2ae35);
  hash ^= hash >>> 16;
  return hash >>> 0;
}

/**
 * Seeded Mulberry32 PRNG for deterministic Fisher-Yates cycle permutations.
 */
function createPrng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function buildCyclePermutation(cycle: number, poolSize: number): number[] {
  const perm = Array.from({ length: poolSize }, (_, index) => index);
  const rand = createPrng(stableHash(`niuren-weekly-pick:v2:cycle:${cycle}:size:${poolSize}`));
  for (let i = poolSize - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    [perm[i], perm[j]] = [perm[j], perm[i]];
  }
  return perm;
}

/**
 * Deterministically picks one weekly recommended video for all users based on
 * the Beijing Monday 00:00 week index.
 *
 * Guarantees:
 * - Empty pool -> null
 * - Pool size 1 -> always returns that single video
 * - Pool size 2 -> strictly alternates every week (zero adjacent repeats)
 * - Pool size >= 3 -> deterministic Fisher-Yates cycle permutation; if the first
 *   item of a cycle matches the last item of the previous cycle, indices 0 and 1
 *   are swapped (never modifying index N-1, so non-recursive and guaranteed
 *   zero adjacent-week repeats whenever the eligible pool is unchanged).
 *
 * Stability boundary:
 * - Input order does not affect selection (candidates are sorted by `id`).
 * - Changing the eligible candidate pool (adding/removing videos) may change the
 *   selected index for that week because `poolSize` and sorted positions change.
 */
export function pickWeeklyVideo(
  candidates: readonly Video[],
  now: Date = new Date(),
): WeeklyPickResult | null {
  const eligible = candidates
    .filter(isEligibleWeeklyVideo)
    .slice()
    .sort((a, b) => a.id.localeCompare(b.id));

  const poolSize = eligible.length;
  if (poolSize === 0) return null;

  const weekKey = getBeijingWeekKey(now);
  if (poolSize === 1) {
    return { weekKey, video: eligible[0] };
  }

  const weekIndex = getBeijingWeekIndex(now);
  if (poolSize === 2) {
    const startParity = stableHash("niuren-weekly-pick:v2:pair") & 1;
    const index = (((weekIndex + startParity) % 2) + 2) % 2;
    return { weekKey, video: eligible[index] };
  }

  const cycle = Math.floor(weekIndex / poolSize);
  const offset = ((weekIndex % poolSize) + poolSize) % poolSize;
  const perm = buildCyclePermutation(cycle, poolSize);
  const prevPerm = buildCyclePermutation(cycle - 1, poolSize);
  if (perm[0] === prevPerm[poolSize - 1]) {
    [perm[0], perm[1]] = [perm[1], perm[0]];
  }

  return { weekKey, video: eligible[perm[offset]] };
}
