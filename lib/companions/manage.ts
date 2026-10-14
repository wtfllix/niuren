import "server-only";
import { z } from "zod";
import { CompanionError } from "@/lib/companion/config";
import { companionSchema, categorySchema, companionSlug } from "./schema";
import { readCatalog, saveCatalogFile } from "./catalog";
import { validatePublishedAssets } from "./assets";
import { storeRepository } from "./service";
export const manageCompanionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("product"), originalId: companionSlug.nullable(), product: companionSchema, revision: z.string() }).strict(),
  z.object({ action: z.literal("category"), originalId: companionSlug.nullable(), category: categorySchema, revision: z.string() }).strict(),
]);
export async function saveManagedCompanion(body: z.infer<typeof manageCompanionSchema>) {
  const repo = storeRepository();
  return repo.catalogLock(async () => {
    try {
      const catalog = await readCatalog();
      if (body.action === "category") {
        const previous = body.originalId ? catalog.categories.find((c) => c.id === body.originalId) : undefined;
        if (body.originalId && !previous) throw new Error("原分类不存在。");
        if (previous && body.category.id !== previous.id) throw new Error("分类 ID 不可修改，请新增分类并迁移商品。");
        if (!previous && catalog.categories.some((c) => c.id === body.category.id)) throw new Error("分类 ID 已存在。");
        const categories = catalog.categories.filter((c) => c.id !== body.category.id).concat(body.category);
        return await saveCatalogFile("categories", categories, body.revision);
      }
      const previous = body.originalId ? catalog.products.find((p) => p.id === body.originalId) : undefined;
      if (body.originalId && !previous) throw new Error("原商品不存在。");
      const hasOwners = previous ? await repo.hasOwners(previous.id) : false;
      const locked = previous && (previous.status !== "draft" || previous.publishedOnce || hasOwners);
      if (locked && body.product.id !== previous.id) throw new Error("已发布或已拥有的公仔 ID 不可修改。");
      if (locked && body.product.status === "draft") throw new Error("已发布公仔只能归档，不能退回草稿。");
      if (catalog.products.some((p) => p.id === body.product.id && p.id !== previous?.id)) throw new Error("商品 ID 已存在。");
      const product = { ...body.product, publishedOnce: Boolean(locked || body.product.status !== "draft") };
      if (product.status !== "draft") await validatePublishedAssets(product);
      return await saveCatalogFile("products", catalog.products.filter((p) => p.id !== previous?.id).concat(product), body.revision);
    } catch (error) {
      if (error instanceof CompanionError) throw error;
      throw new CompanionError(error instanceof Error ? error.message : "保存失败。", 400);
    }
  });
}
