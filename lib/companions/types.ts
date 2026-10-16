export const DEFAULT_COMPANION_ID = "default";
export type CompanionState = "active" | "sleep";
export type CompanionAssetKey = "store" | CompanionState;
export const DEFAULT_COMPANION_ASSETS = {
  store: "/companion/cow/idle.png?v=3",
  active: "/companion/cow/active.png?v=3",
  sleep: "/companion/cow/sleep.png?v=3",
};
export type CompanionAssets = typeof DEFAULT_COMPANION_ASSETS & { storeDetail?: string };
export type Companion = {
  id: string; name: string; description: string | null; category: string; tags: string[];
  price: number; featured: boolean; status: "draft" | "published" | "archived";
  sortOrder: number; availableFrom: string | null; availableUntil: string | null;
  assets: CompanionAssets; publishedOnce?: boolean;
};
export type CompanionCategory = { id: string; name: string; sortOrder: number; enabled: boolean };
export type CompanionOwnership = {
  companionId: string; acquiredAt: string; acquisitionType: "default" | "purchase" | "admin"; pricePaid: number;
};
export type CompanionStoreState = {
  categories: CompanionCategory[]; products: Companion[]; ownership: CompanionOwnership[];
  selectedCompanionId: string; selectedCompanion: Companion; balance: number | null; authenticated: boolean;
  catalogUnavailable?: boolean;
};
export const defaultCompanion: Companion = {
  id: DEFAULT_COMPANION_ID, name: "牛棚牛崽", description: null, category: "daily", tags: [],
  price: 0, featured: true, status: "published", sortOrder: 0,
  availableFrom: null, availableUntil: null, assets: DEFAULT_COMPANION_ASSETS, publishedOnce: true,
};
