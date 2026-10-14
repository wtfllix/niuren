import { z } from "zod";
import { DEFAULT_COMPANION_ID } from "./types";

export const companionSlug = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(64);
const order = z.number().int().min(0).max(1_000_000);
// Only site-owned image paths; never arbitrary URLs, scripts, or traversal.
const asset = z.string().max(240).refine((s) => s === "" || /^\/companion\/cow\/(idle|active|sleep)\.png\?v=3$/.test(s)
  || /^\/api\/companion-assets\/[a-z0-9]+(?:-[a-z0-9]+)*\/(store|work|idle|sleep)-[a-f0-9]{64}\.webp$/.test(s), "素材路径无效");
const date = z.iso.datetime({ offset: true }).nullable();
export const categorySchema = z.object({ id: companionSlug, name: z.string().trim().min(1).max(32), sortOrder: order, enabled: z.boolean() }).strict();
export const companionSchema = z.object({
  id: companionSlug, name: z.string().trim().min(1).max(60), description: z.string().max(1000).nullable(),
  category: companionSlug, tags: z.array(z.string().trim().min(1).max(32)).max(20),
  price: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER), featured: z.boolean(),
  status: z.enum(["draft", "published", "archived"]), sortOrder: order,
  availableFrom: date, availableUntil: date,
  assets: z.object({ store: asset, work: asset, idle: asset, sleep: asset, storeDetail: asset.optional() }).strict(),
  publishedOnce: z.boolean().optional(),
}).strict().superRefine((item, ctx) => {
  if (item.status !== "draft") for (const key of ["store", "work", "idle", "sleep"] as const) {
    if (!item.assets[key]) ctx.addIssue({ code: "custom", path: ["assets", key], message: `发布必须提供 ${key} 素材` });
  }
  if (item.availableFrom && item.availableUntil && Date.parse(item.availableFrom) >= Date.parse(item.availableUntil)) {
    ctx.addIssue({ code: "custom", path: ["availableUntil"], message: "结束时间必须晚于开始时间" });
  }
  if (item.id === DEFAULT_COMPANION_ID && (item.status !== "published" || item.price !== 0 || item.availableFrom || item.availableUntil)) {
    ctx.addIssue({ code: "custom", message: "默认公仔必须永久免费且可用" });
  }
});

export function validateCatalog(products: unknown, categories: unknown) {
  const parsed = { products: z.array(companionSchema).max(1000).parse(products), categories: z.array(categorySchema).max(100).parse(categories) };
  for (const rows of [parsed.products, parsed.categories]) {
    if (new Set(rows.map((r) => r.id)).size !== rows.length) throw new Error("ID 不能重复。");
  }
  const ids = new Set(parsed.categories.map((c) => c.id));
  if (parsed.categories.some((c) => ["featured", "mine"].includes(c.id))) throw new Error("推荐和我的是保留分类。");
  if (parsed.products.some((p) => !ids.has(p.category))) throw new Error("商品分类不存在。");
  if (!parsed.products.some((p) => p.id === DEFAULT_COMPANION_ID)) throw new Error("不能删除默认公仔。");
  return parsed;
}
