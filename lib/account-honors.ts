export type HonorType = "medal" | "sticker";
export type HonorShape = "circle" | "square";

export type HonorDefinition = {
  id: string;
  label: string;
  english: string;
  type: HonorType;
  shape: HonorShape;
  imageUrl?: string;
  limited?: boolean;
  unlockDescription: string;
  secret?: boolean;
  public?: boolean;
  category?: "community" | "checkin" | "event";
  sortOrder?: number;
};

export type HonorRequirement = { label: string; done: boolean };
export type EventStickerProgress = { rated: boolean; commented: boolean };

export type AccountHonorCollectionItem = Pick<HonorDefinition, "id" | "label" | "english" | "type" | "shape" | "imageUrl" | "limited" | "category"> & {
  owned: boolean;
  unlockedAt: string | null;
  unlockDescription: string;
  secret: boolean;
  progress: { current: number; target: number; unit?: string } | null;
  requirements?: HonorRequirement[];
};

// Honor IDs are persistent database identifiers. Never rename or reuse an ID after release.
export const ACCOUNT_HONORS = [
  { id: "chat", label: "热心交流", english: "CHAT", type: "medal", shape: "circle", unlockDescription: "暂未开放获取", public: false },
  { id: "predict", label: "竞猜达人", english: "PREDICT", type: "medal", shape: "square", unlockDescription: "暂未开放获取", public: false },
  { id: "watch", label: "追剧达人", english: "WATCH", type: "medal", shape: "circle", unlockDescription: "暂未开放获取", public: false },
  { id: "star", label: "社区之星", english: "STAR", type: "medal", shape: "square", unlockDescription: "暂未开放获取", public: false },
  { id: "oracle", label: "神预测", english: "ORACLE", type: "medal", shape: "circle", unlockDescription: "暂未开放获取", public: false },
  { id: "companion", label: "陪伴达人", english: "COMPANION", type: "medal", shape: "square", unlockDescription: "暂未开放获取", public: false },
  { id: "shanghai_pickem_bronze", label: "上海冠军赛铜币", english: "PICK'EMS BRONZE", type: "medal", shape: "circle", imageUrl: "/images/account/honors/shanghai_pickem_bronze-web-v1.webp", unlockDescription: "参与 2026 上海冠军赛竞猜", category: "event" },
  { id: "shanghai_pickem_silver", label: "上海冠军赛银币", english: "PICK'EMS SILVER", type: "medal", shape: "circle", imageUrl: "/images/account/honors/shanghai_pickem_silver-web-v1.webp", unlockDescription: "上海冠军赛竞猜最终得分达到 10 分", category: "event" },
  { id: "shanghai_pickem_gold", label: "上海冠军赛金币", english: "PICK'EMS GOLD", type: "medal", shape: "circle", imageUrl: "/images/account/honors/shanghai_pickem_gold-web-v1.webp", unlockDescription: "上海冠军赛竞猜最终得分达到 18 分", category: "event" },
  { id: "shanghai_pickem_diamond", label: "上海冠军赛钻石币", english: "PICK'EMS DIAMOND", type: "medal", shape: "circle", imageUrl: "/images/account/honors/shanghai_pickem_diamond-web-v1.webp", unlockDescription: "最终得分达到 27 分，并正确预测冠军", category: "event" },
  { id: "first_resident", label: "正式入住", english: "RESIDENT", type: "sticker", shape: "square", imageUrl: "/images/account/honors/first_resident-web-v1.webp", unlockDescription: "正式注册成为三千牛棚居民", category: "community" },
  { id: "left_a_mark", label: "留下足迹", english: "FOOTPRINT", type: "sticker", shape: "circle", imageUrl: "/images/account/honors/left_a_mark-web-v1.webp", unlockDescription: "发布至少 1 条留言或便利贴", category: "community", public: false },
  { id: "checkin_7", label: "常来坐坐", english: "REGULAR VISITOR", type: "sticker", shape: "circle", imageUrl: "/images/account/honors/checkin_7-web-v1.webp", unlockDescription: "累计打卡 7 天", category: "checkin" },
  { id: "checkin_30", label: "牛棚熟客", english: "FAMILIAR FACE", type: "sticker", shape: "circle", imageUrl: "/images/account/honors/checkin_30-web-v1.webp", unlockDescription: "累计打卡 30 天", category: "checkin" },
  { id: "checkin_100", label: "百日相伴", english: "100 DAYS TOGETHER", type: "sticker", shape: "circle", imageUrl: "/images/account/honors/checkin_100-web-v1.webp", unlockDescription: "累计打卡 100 天", category: "checkin" },
  { id: "checkin_365", label: "一年同行", english: "ONE YEAR TOGETHER", type: "sticker", shape: "circle", imageUrl: "/images/account/honors/checkin_365-web-v1.webp", unlockDescription: "累计打卡 365 天", category: "checkin" },
  { id: "anniversary", label: "周年纪念", english: "ANNIVERSARY", type: "sticker", shape: "circle", limited: true, unlockDescription: "暂未开放获取", public: false },
  { id: "event", label: "活动参与", english: "EVENT", type: "sticker", shape: "square", unlockDescription: "暂未开放获取", public: false },
  { id: "regular", label: "牛棚常驻", english: "REGULAR", type: "sticker", shape: "circle", unlockDescription: "暂未开放获取", public: false },
  { id: "special", label: "特别纪念", english: "SPECIAL", type: "sticker", shape: "square", limited: true, unlockDescription: "暂未开放获取", public: false },
  { id: "shanghai-champion", label: "上海冠军赛", english: "SHANGHAI", type: "sticker", shape: "circle", limited: true, unlockDescription: "暂未开放获取", public: false },
  // 活动纪念贴纸：一张对应一个 timeline event，ID 直接复用稳定的 event ID。
  // 即使 event 从内容中移除，也先保留定义，避免已发放的荣誉变成孤儿记录。
  { id: "event_mtenmsde", label: "太古里之行", english: "2024.01.02", type: "sticker", shape: "circle", imageUrl: "/images/account/honors/events/event_mtenmsde.webp", unlockDescription: "成都太古里 · 活动纪念", category: "event", sortOrder: 1000 },
  { id: "event_mtengzhh", label: "虎牙三小只 · 成都行", english: "2024.01.04", type: "sticker", shape: "circle", imageUrl: "/images/account/honors/events/event_mtengzhh.webp", unlockDescription: "成都 · 活动纪念", category: "event", sortOrder: 1001 },
  { id: "event_demo_001", label: "Yamzzi · 初次相遇", english: "2024.06.08", type: "sticker", shape: "circle", imageUrl: "/images/account/honors/events/event_demo_001.webp", unlockDescription: "上海 · 活动纪念", category: "event", sortOrder: 1002 },
  { id: "event_demo_002", label: "Kita", english: "2024.08.10", type: "sticker", shape: "circle", imageUrl: "/images/account/honors/events/event_demo_002.webp", unlockDescription: "活动纪念贴纸", category: "event", sortOrder: 1003 },
  { id: "event_demo_004", label: "不问深冬", english: "2026.07.28", type: "sticker", shape: "circle", imageUrl: "/images/account/honors/events/event_demo_004.webp", unlockDescription: "活动纪念贴纸", category: "event", sortOrder: 1004 },
  { id: "event_demo_003", label: "冷水鱼 · 户外团播", english: "2026.08.16", type: "sticker", shape: "circle", imageUrl: "/images/account/honors/events/event_demo_003.webp", unlockDescription: "活动纪念贴纸", category: "event", sortOrder: 1005 },
  { id: "event_mteo65jr", label: "牛来team · 户外团播", english: "2026.08.17", type: "sticker", shape: "circle", imageUrl: "/images/account/honors/events/event_mteo65jr.webp", unlockDescription: "芜湖 · 活动纪念", category: "event", sortOrder: 1006 },
  { id: "event_demo_006", label: "乔乔乔大王 · 七夕", english: "2026.08.19", type: "sticker", shape: "circle", imageUrl: "/images/account/honors/events/event_demo_006.webp", unlockDescription: "三哥田螺 · 活动纪念", category: "event", sortOrder: 1007 },
  { id: "event_mtenvyxk", label: "乔乔乔大王 · 海洋公园", english: "2026.08.24", type: "sticker", shape: "circle", imageUrl: "/images/account/honors/events/event_mtenvyxk.webp", unlockDescription: "成都 · 活动纪念", category: "event", sortOrder: 1008 },
  { id: "event_mu9mfysp", label: "小妍 · 户外团播", english: "2026.09.20", type: "sticker", shape: "circle", imageUrl: "/images/account/honors/events/event_mu9mfysp.webp", unlockDescription: "苏州 · 活动纪念", category: "event", sortOrder: 1009 },
  { id: "event_mu9zait8", label: "🐑妈 · 首次线下碰面", english: "2026.09.20", type: "sticker", shape: "circle", imageUrl: "/images/account/honors/events/event_mu9zait8.webp", unlockDescription: "苏州 · 活动纪念", category: "event", sortOrder: 1010 },
  { id: "event_muep09ry", label: "🐑妈迷你锅盖 · 烤肉1", english: "2026.09.22", type: "sticker", shape: "circle", imageUrl: "/images/account/honors/events/event_muep09ry.webp", unlockDescription: "苏州 · 活动纪念", category: "event", sortOrder: 1011 },
  { id: "event_mv6zhzlt", label: "唯嘉 · 引导型户外", english: "2026.10.13", type: "sticker", shape: "circle", imageUrl: "/images/account/honors/events/event_mv6zhzlt.webp", unlockDescription: "上海 · 活动纪念", category: "event", sortOrder: 1012 },
  { id: "event_mviv1syp", label: "蔓越莓 · 小芳芳的由来", english: "2026.10.17", type: "sticker", shape: "circle", imageUrl: "/images/account/honors/events/event_mviv1syp.webp", unlockDescription: "上海 · 活动纪念", category: "event", sortOrder: 1013 },
  { id: "event_mvfeyu5b", label: "牛人 · 童话小镇", english: "2026.10.19", type: "sticker", shape: "circle", imageUrl: "/images/account/honors/events/event_mvfeyu5b.webp", unlockDescription: "童话小镇 · 活动纪念", category: "event", sortOrder: 1014 },
  { id: "event_mviacu7v", label: "图一双烟超苏芙 · 童话小镇", english: "2026.10.21", type: "sticker", shape: "circle", imageUrl: "/images/account/honors/events/event_mviacu7v.webp", unlockDescription: "童话小镇 · 活动纪念", category: "event", sortOrder: 1015 },
  { id: "event_mwbiex45", label: "苏弟凯文 · 牛牛面试", english: "2026.11.10", type: "sticker", shape: "circle", imageUrl: "/images/account/honors/events/event_mwbiex45.webp", unlockDescription: "杭州 · 活动纪念", category: "event", sortOrder: 1016 },
  { id: "event_mwfa4i7k", label: "旅牛 · 江西三日行 D1", english: "2026.11.11", type: "sticker", shape: "circle", imageUrl: "/images/account/honors/events/event_mwfa4i7k.webp", unlockDescription: "江西葛仙村 · 活动纪念", category: "event", sortOrder: 1017 },
  { id: "event_mwfazm03", label: "旅牛 · 江西三日行 D2", english: "2026.11.12", type: "sticker", shape: "circle", imageUrl: "/images/account/honors/events/event_mwfazm03.webp", unlockDescription: "江西三清山 · 活动纪念", category: "event", sortOrder: 1018 },
  { id: "event_mwfbao6c", label: "旅牛 · 江西三日行 D3", english: "2026.11.13", type: "sticker", shape: "circle", imageUrl: "/images/account/honors/events/event_mwfbao6c.webp", unlockDescription: "江西婺女洲 · 活动纪念", category: "event", sortOrder: 1019 },
  { id: "event_mwund6pf", label: "牛牛传媒 · 长公主首秀", english: "2026.11.20", type: "sticker", shape: "circle", imageUrl: "/images/account/honors/events/event_mwund6pf.webp", unlockDescription: "长公主首秀 · 活动纪念", category: "event", sortOrder: 1020 },
  { id: "event_mxhtwm1l", label: "乔乔乔大王 · 厦门夜市", english: "2026.12.11", type: "sticker", shape: "circle", imageUrl: "/images/account/honors/events/event_mxhtwm1l.webp", unlockDescription: "厦门夜市 · 活动纪念", category: "event", sortOrder: 1021 },
  { id: "event_mxhu5sca", label: "罗非鱼 · 米其林大餐", english: "2026.12.11", type: "sticker", shape: "circle", imageUrl: "/images/account/honors/events/event_mxhu5sca.webp", unlockDescription: "厦门 · 活动纪念", category: "event", sortOrder: 1022 },
  { id: "event_mxhtgb92", label: "牛牛传媒 · 做饭日", english: "2026.12.02", type: "sticker", shape: "circle", imageUrl: "/images/account/honors/events/event_mxhtgb92.webp", unlockDescription: "杭州 · 活动纪念", category: "event", sortOrder: 1023 },
  { id: "event_mxhtrcl7", label: "牛牛传媒 · 夜走西湖", english: "2026.12.03", type: "sticker", shape: "circle", imageUrl: "/images/account/honors/events/event_mxhtrcl7.webp", unlockDescription: "西湖 · 活动纪念", category: "event", sortOrder: 1024 },
] as const satisfies readonly HonorDefinition[];

export type Honor = HonorDefinition;
export type AccountHonorId = (typeof ACCOUNT_HONORS)[number]["id"];

// Event stickers share their honor ID with the timeline event ID.
export const ACCOUNT_EVENT_STICKER_IDS = ACCOUNT_HONORS
  .filter((honor) => (honor as HonorDefinition).category === "event" && honor.type === "sticker")
  .map((honor) => honor.id);
const eventStickerIds = new Set<string>(ACCOUNT_EVENT_STICKER_IDS);

const honorById = new Map<string, HonorDefinition>(ACCOUNT_HONORS.map((honor) => [honor.id, honor]));

export function getHonorById(id: string) {
  return honorById.get(id);
}

export function isKnownHonorId(id: string): id is AccountHonorId {
  return honorById.has(id);
}

export function isEventStickerId(id: string) {
  return eventStickerIds.has(id);
}

const honorDateFormatter = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Shanghai",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/**
 * Formats an honor's real `unlockedAt` timestamp as `YYYY.MM.DD` in `Asia/Shanghai`.
 * Returns `null` when missing or invalid so callers never fabricate placeholder dates.
 */
export function formatHonorDate(unlockedAt: string | null | undefined): string | null {
  if (!unlockedAt || typeof unlockedAt !== "string") return null;
  const trimmed = unlockedAt.trim();
  if (!trimmed) return null;
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return null;
  return honorDateFormatter.format(parsed).replaceAll("-", ".");
}
