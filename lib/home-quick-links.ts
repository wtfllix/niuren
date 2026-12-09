export const MAX_CUSTOM_QUICK_LINKS = 3;

export type HomeQuickLinkCategory = "community" | "live" | "games" | "tools";

export type HomeQuickLinkIconName =
  | "message-square-heart"
  | "map-pin"
  | "trophy"
  | "messages-square"
  | "flame"
  | "sparkles"
  | "tv"
  | "gamepad-2"
  | "wind"
  | "crosshair"
  | "bar-chart-3";

export type HomeQuickLinkPreset = {
  readonly id: string;
  readonly label: string;
  readonly desc: string;
  readonly href: string;
  readonly external?: boolean;
  readonly category: HomeQuickLinkCategory;
  readonly icon: HomeQuickLinkIconName;
};

export const HOME_QUICK_LINK_CATEGORIES: readonly {
  readonly id: HomeQuickLinkCategory;
  readonly label: string;
}[] = [
  { id: "community", label: "社区互动" },
  { id: "live", label: "直播弹幕" },
  { id: "games", label: "趣味小游戏" },
  { id: "tools", label: "工具与档案" },
] as const;

/**
 * 首页快捷入口可选预设单一真相注册表（槽位 2–4；槽位 1 固定为小牛书）。
 * 数据库仅保存稳定的 preset id；后续新增、改文案或下线模块只需维护此处即可全链路联动。
 */
export const HOME_QUICK_LINK_PRESETS = [
  {
    id: "say",
    label: "想对牛人说",
    desc: "便利贴留言墙",
    href: "/say",
    category: "community",
    icon: "message-square-heart",
  },
  {
    id: "map",
    label: "牛崽地图",
    desc: "全国牛崽分布",
    href: "/map",
    category: "community",
    icon: "map-pin",
  },
  {
    id: "ranking",
    label: "夯拉榜",
    desc: "趣味排行榜",
    href: "/ranking",
    category: "community",
    icon: "trophy",
  },
  {
    id: "danmu",
    label: "直播弹幕",
    desc: "实时弹幕现场",
    href: "/danmu",
    category: "live",
    icon: "messages-square",
  },
  {
    id: "danmu_hot",
    label: "弹幕热榜",
    desc: "精选弹幕热梗",
    href: "/danmu/hot",
    category: "live",
    icon: "flame",
  },
  {
    id: "companion",
    label: "直播伴侣",
    desc: "陪伴小窗与商城",
    href: "/companion",
    category: "live",
    icon: "sparkles",
  },
  {
    id: "live_room",
    label: "牛人直播间",
    desc: "虎牙 116864",
    href: "https://www.huya.com/116864",
    external: true,
    category: "live",
    icon: "tv",
  },
  {
    id: "merge_calf",
    label: "合成大牛崽",
    desc: "休闲合成小游戏",
    href: "/games/merge-calf",
    category: "games",
    icon: "gamepad-2",
  },
  {
    id: "swing",
    label: "牛知了",
    desc: "夏夜甩牛小游戏",
    href: "/games/swing",
    category: "games",
    icon: "wind",
  },
  {
    id: "pubg",
    label: "PUBG 工具",
    desc: "密室地图与测距",
    href: "/pubg",
    category: "tools",
    icon: "crosshair",
  },
  {
    id: "stats",
    label: "行程评分",
    desc: "户外与活动评分",
    href: "/stats",
    category: "tools",
    icon: "bar-chart-3",
  },
] as const satisfies readonly HomeQuickLinkPreset[];

export type HomeQuickLinkPresetId = (typeof HOME_QUICK_LINK_PRESETS)[number]["id"];

const PRESET_BY_ID = new Map<string, HomeQuickLinkPreset>(
  HOME_QUICK_LINK_PRESETS.map((preset) => [preset.id, preset]),
);

export function isKnownQuickLinkId(id: string): id is HomeQuickLinkPresetId {
  return PRESET_BY_ID.has(id);
}

export function getQuickLinkPreset(id: string): HomeQuickLinkPreset | undefined {
  return PRESET_BY_ID.get(id);
}

export function normalizeQuickLinkIds(ids: readonly string[]): HomeQuickLinkPresetId[] {
  const seen = new Set<HomeQuickLinkPresetId>();
  const normalized: HomeQuickLinkPresetId[] = [];
  for (const id of ids) {
    if (!isKnownQuickLinkId(id) || seen.has(id)) continue;
    seen.add(id);
    normalized.push(id);
    if (normalized.length >= MAX_CUSTOM_QUICK_LINKS) break;
  }
  return normalized;
}
