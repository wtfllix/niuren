export type CinemaPlatform = "bilibili";
export type CinemaClipStatus = "draft" | "published" | "hidden";
export type CinemaSubmissionStatus = "pending" | "reviewed" | "rejected";
export type CinemaGameSort = "default" | "latest" | "count";
export type CinemaClipSort = "latest" | "oldest" | "live_date" | "source_published";

export type CinemaGame = {
  id: string;
  name: string;
  slug: string;
  coverUrl: string | null;
  description: string | null;
  sortOrder: number;
  isVisible: boolean;
  publishedClipCount: number;
  totalClipCount?: number;
  latestPublishedAt?: string | null;
  createdAt: string;
  updatedAt: string;
};

export type CinemaClip = {
  id: string;
  gameId: string;
  gameName: string;
  gameSlug: string;
  title: string;
  platform: CinemaPlatform;
  externalId: string;
  part: number;
  sourceUrl: string;
  coverUrl: string | null;
  author: string;
  durationSeconds: number | null;
  liveDate: string | null;
  sourcePublishedAt: string | null;
  publishedAt: string | null;
  description: string | null;
  status: CinemaClipStatus;
  createdAt: string;
  updatedAt: string;
};

export type CinemaSubmission = {
  id: string;
  gameName: string;
  platform: CinemaPlatform;
  externalId: string;
  part: number;
  sourceUrl: string;
  status: CinemaSubmissionStatus;
  reviewedBy: string | null;
  reviewedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type CinemaPublicGame = {
  id: string;
  name: string;
  slug: string;
  coverUrl: string | null;
  description: string | null;
  sortOrder: number;
  publishedClipCount: number;
  latestPublishedAt: string | null;
};

export type CinemaPublicClip = {
  id: string;
  gameId: string;
  gameName: string;
  gameSlug: string;
  title: string;
  platform: CinemaPlatform;
  externalId: string;
  part: number;
  sourceUrl: string;
  coverUrl: string | null;
  author: string;
  durationSeconds: number | null;
  liveDate: string | null;
  sourcePublishedAt: string | null;
  publishedAt: string;
  description: string | null;
};

export type CinemaPagedResult<T> = {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
};

export const CINEMA_HOME_RECENT_LIMIT = 8;
export const CINEMA_GAME_PAGE_SIZE = 24;
export const CINEMA_MANAGE_PAGE_SIZE = 24;

export function formatDurationSeconds(seconds: number | null | undefined): string {
  if (typeof seconds !== "number" || !Number.isFinite(seconds) || seconds <= 0) return "";
  const total = Math.floor(seconds);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }
  return `${String(minutes).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function parseDurationInput(input: string | number | null | undefined): number | null {
  if (input === null || input === undefined) return null;
  if (typeof input === "number") {
    if (!Number.isInteger(input) || input <= 0 || input > 864_000) {
      throw new Error("视频时长必须为有效的正整数秒（不超过 240 小时）。");
    }
    return input;
  }
  const trimmed = input.trim();
  if (!trimmed) return null;
  if (/^\d+$/.test(trimmed)) {
    const seconds = Number(trimmed);
    if (!Number.isSafeInteger(seconds) || seconds <= 0 || seconds > 864_000) {
      throw new Error("视频时长超出允许范围。");
    }
    return seconds;
  }
  const parts = trimmed.split(":");
  if (parts.length !== 2 && parts.length !== 3) {
    throw new Error("视频时长请使用 MM:SS 或 HH:MM:SS 格式。");
  }
  const nums = parts.map((segment) => {
    if (!/^\d{1,3}$/.test(segment)) return Number.NaN;
    return Number(segment);
  });
  if (nums.some((n) => !Number.isInteger(n) || n < 0)) {
    throw new Error("视频时长请使用 MM:SS 或 HH:MM:SS 格式。");
  }
  let seconds = 0;
  if (nums.length === 2) {
    const [m, s] = nums;
    if (s >= 60) throw new Error("视频时长秒数应小于 60。");
    seconds = m * 60 + s;
  } else {
    const [h, m, s] = nums;
    if (m >= 60 || s >= 60) throw new Error("视频时长分钟和秒数应小于 60。");
    seconds = h * 3600 + m * 60 + s;
  }
  if (seconds <= 0 || seconds > 864_000) {
    throw new Error("视频时长必须大于 0 且不超过 240 小时。");
  }
  return seconds;
}

export function formatPlatformLabel(platform: CinemaPlatform): string {
  switch (platform) {
    case "bilibili":
      return "哔哩哔哩";
  }
}
