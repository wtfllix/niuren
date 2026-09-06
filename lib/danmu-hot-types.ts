export const DANMU_HOT_STATUSES = ["pending", "published", "ignored"] as const;
export type DanmuHotStatus = (typeof DANMU_HOT_STATUSES)[number];

export const DANMU_HOT_SORTS = ["messages", "likes", "favorites"] as const;
export type DanmuHotSort = (typeof DANMU_HOT_SORTS)[number];

export type DanmuHotItem = {
  id: string;
  content: string;
  firstSeenDate: string;
  lastSeenDate: string;
  totalMessageCount: number;
  activeSessionCount: number;
  likeCount: number;
  favoriteCount: number;
  likedByViewer: boolean;
  favoritedByViewer: boolean;
};

export type DanmuHotResponse = {
  enabled: boolean;
  interactionsEnabled: boolean;
  preview?: boolean;
  generatedAt: string;
  sort: DanmuHotSort;
  items: DanmuHotItem[];
  collectionNote: string;
  error?: string;
};

export type AdminDanmuHotItem = Omit<DanmuHotItem, "likedByViewer" | "favoritedByViewer"> & {
  dayMessageCount?: number;
  dayCountExact?: boolean;
  peakMessageCount?: number;
  peakWindowIndex?: number;
  status: DanmuHotStatus;
  variants: Array<{ id: string; content: string }>;
};

export type DanmuHotSource = "daily" | "windows";
