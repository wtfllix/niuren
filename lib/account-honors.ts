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

export type AccountHonorCollectionItem = Pick<HonorDefinition, "id" | "label" | "english" | "type" | "shape" | "imageUrl" | "limited" | "category"> & {
  owned: boolean;
  unlockedAt: string | null;
  unlockDescription: string;
  secret: boolean;
  progress: { current: number; target: number; unit?: string } | null;
};

// Honor IDs are persistent database identifiers. Never rename or reuse an ID after release.
export const ACCOUNT_HONORS = [
  { id: "chat", label: "热心交流", english: "CHAT", type: "medal", shape: "circle", unlockDescription: "暂未开放获取", public: false },
  { id: "predict", label: "竞猜达人", english: "PREDICT", type: "medal", shape: "square", unlockDescription: "暂未开放获取", public: false },
  { id: "watch", label: "追剧达人", english: "WATCH", type: "medal", shape: "circle", unlockDescription: "暂未开放获取", public: false },
  { id: "star", label: "社区之星", english: "STAR", type: "medal", shape: "square", unlockDescription: "暂未开放获取", public: false },
  { id: "oracle", label: "神预测", english: "ORACLE", type: "medal", shape: "circle", unlockDescription: "暂未开放获取", public: false },
  { id: "companion", label: "陪伴达人", english: "COMPANION", type: "medal", shape: "square", unlockDescription: "暂未开放获取", public: false },
  { id: "shanghai_pickem_bronze", label: "上海冠军赛竞猜铜币", english: "PICK'EMS BRONZE", type: "medal", shape: "circle", imageUrl: "/images/account/honors/shanghai_pickem_bronze.png", unlockDescription: "参与 2026 上海冠军赛竞猜", category: "event" },
  { id: "shanghai_pickem_silver", label: "上海冠军赛竞猜银币", english: "PICK'EMS SILVER", type: "medal", shape: "circle", imageUrl: "/images/account/honors/shanghai_pickem_silver.png", unlockDescription: "上海冠军赛竞猜最终得分达到 10 分", category: "event" },
  { id: "shanghai_pickem_gold", label: "上海冠军赛竞猜金币", english: "PICK'EMS GOLD", type: "medal", shape: "circle", imageUrl: "/images/account/honors/shanghai_pickem_gold.png", unlockDescription: "上海冠军赛竞猜最终得分达到 18 分", category: "event" },
  { id: "shanghai_pickem_diamond", label: "上海冠军赛竞猜钻石币", english: "PICK'EMS DIAMOND", type: "medal", shape: "circle", imageUrl: "/images/account/honors/shanghai_pickem_diamond.png", unlockDescription: "最终得分达到 27 分，并正确预测冠军", category: "event" },
  { id: "first_resident", label: "正式入住", english: "RESIDENT", type: "sticker", shape: "square", imageUrl: "/images/account/honors/first_resident.png", unlockDescription: "正式注册成为三千牛棚居民", category: "community" },
  { id: "left_a_mark", label: "留下足迹", english: "FOOTPRINT", type: "sticker", shape: "circle", imageUrl: "/images/account/honors/left_a_mark.png", unlockDescription: "发布至少 1 条留言或便利贴", category: "community", public: false },
  { id: "checkin_7", label: "常来坐坐", english: "REGULAR VISITOR", type: "sticker", shape: "circle", imageUrl: "/images/account/honors/checkin_7.png", unlockDescription: "累计打卡 7 天", category: "checkin" },
  { id: "checkin_30", label: "牛棚熟客", english: "FAMILIAR FACE", type: "sticker", shape: "circle", imageUrl: "/images/account/honors/checkin_30.png", unlockDescription: "累计打卡 30 天", category: "checkin" },
  { id: "checkin_100", label: "百日相伴", english: "100 DAYS TOGETHER", type: "sticker", shape: "circle", imageUrl: "/images/account/honors/checkin_100.png", unlockDescription: "累计打卡 100 天", category: "checkin" },
  { id: "checkin_365", label: "一年同行", english: "ONE YEAR TOGETHER", type: "sticker", shape: "circle", imageUrl: "/images/account/honors/checkin_365.png", unlockDescription: "累计打卡 365 天", category: "checkin" },
  { id: "anniversary", label: "周年纪念", english: "ANNIVERSARY", type: "sticker", shape: "circle", limited: true, unlockDescription: "暂未开放获取", public: false },
  { id: "event", label: "活动参与", english: "EVENT", type: "sticker", shape: "square", unlockDescription: "暂未开放获取", public: false },
  { id: "regular", label: "牛棚常驻", english: "REGULAR", type: "sticker", shape: "circle", unlockDescription: "暂未开放获取", public: false },
  { id: "special", label: "特别纪念", english: "SPECIAL", type: "sticker", shape: "square", limited: true, unlockDescription: "暂未开放获取", public: false },
  { id: "shanghai-champion", label: "上海冠军赛", english: "SHANGHAI", type: "sticker", shape: "circle", limited: true, unlockDescription: "暂未开放获取", public: false },
] as const satisfies readonly HonorDefinition[];

export type Honor = HonorDefinition;
export type AccountHonorId = (typeof ACCOUNT_HONORS)[number]["id"];

const honorById = new Map<string, HonorDefinition>(ACCOUNT_HONORS.map((honor) => [honor.id, honor]));

export function getHonorById(id: string) {
  return honorById.get(id);
}

export function isKnownHonorId(id: string): id is AccountHonorId {
  return honorById.has(id);
}
