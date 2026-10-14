import "server-only";
import { getDatabasePool } from "@/lib/database";
import type { AccountSession } from "@/lib/account-server";
import { CompanionError } from "@/lib/companion/config";
import { CompanionStoreRepository } from "./repository";
import { companionById, resolveSelected, safeCatalog, saleProducts, sortedCategories } from "./catalog";
import { DEFAULT_COMPANION_ID, type CompanionStoreState } from "./types";

export function storeRepository() {
  const pool = getDatabasePool();
  if (!pool) throw new CompanionError("公仔商店暂时不可用。", 503);
  return new CompanionStoreRepository(pool, "companion-store");
}
export async function storeState(session: AccountSession | null): Promise<CompanionStoreState> {
  const catalog = await safeCatalog();
  const user = session ? await storeRepository().userState(session) : null;
  const ownership = user?.ownership ?? [];
  const ownedIds = ownership.map((o) => o.companionId);
  const selectedCompanion = resolveSelected(catalog, user?.selected ?? null, ownedIds);
  const products = saleProducts(catalog);
  for (const id of ownedIds) {
    const product = companionById(catalog, id);
    if (product && product.status !== "draft" && !products.some((p) => p.id === id)) products.push(product);
  }
  if (!products.some((p) => p.id === DEFAULT_COMPANION_ID)) products.push(resolveSelected(catalog, null, []));
  return { categories: sortedCategories(catalog.categories), products, ownership,
    selectedCompanionId: selectedCompanion.id, selectedCompanion, balance: user?.balance ?? null,
    authenticated: Boolean(session), catalogUnavailable: catalog.unavailable };
}
