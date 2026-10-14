import "server-only";
import fs from "node:fs/promises";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { validateCatalog } from "./schema";
import { defaultCompanion, DEFAULT_COMPANION_ID, type Companion, type CompanionCategory } from "./types";

export const companionDataRoot = () => path.resolve(process.env.COMPANION_DATA_DIR || path.join(process.cwd(), ".local", "companion-store"));
export type CatalogSnapshot = { products: Companion[]; categories: CompanionCategory[]; revision: string };
const revision = (products: unknown, categories: unknown) => createHash("sha256").update(JSON.stringify({ products, categories })).digest("hex");

// Single process initialization plus atomic, exclusive first-create. Persistent
// data is never overwritten by seed files on a later deploy.
let initialization: Promise<void> | undefined;
let initializedRoot = "";
async function initialize() {
  const root = companionDataRoot();
  if (initializedRoot !== root) { initialization = undefined; initializedRoot = root; }
  initialization ??= (async () => {
    await fs.mkdir(root, { recursive: true, mode: 0o700 });
    for (const name of ["catalog.json", "categories.json"]) {
      const destination = path.join(root, name);
      try { await fs.access(destination); continue; } catch {}
      const seed = await fs.readFile(path.join(process.cwd(), "data", "companions", name));
      const temporary = `${destination}.${randomUUID()}.tmp`;
      try {
        await fs.writeFile(temporary, seed, { flag: "wx", mode: 0o600 });
        try { await fs.link(temporary, destination); } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
        }
      } finally { await fs.unlink(temporary).catch(() => {}); }
    }
  })().catch((error) => { initialization = undefined; throw error; });
  await initialization;
}

export async function readCatalog(): Promise<CatalogSnapshot> {
  await initialize();
  const root = companionDataRoot();
  const [products, categories] = await Promise.all([fs.readFile(path.join(root, "catalog.json"), "utf8"), fs.readFile(path.join(root, "categories.json"), "utf8")]);
  const parsed = validateCatalog(JSON.parse(products), JSON.parse(categories));
  return { ...parsed, revision: revision(parsed.products, parsed.categories) };
}

export async function safeCatalog() {
  try { return { ...await readCatalog(), unavailable: false }; }
  catch { return { products: [defaultCompanion], categories: [{ id: "daily", name: "日常", sortOrder: 10, enabled: true }], revision: "", unavailable: true }; }
}
export function isForSale(product: Companion, now = new Date()) {
  return product.status === "published" && (!product.availableFrom || Date.parse(product.availableFrom) <= +now)
    && (!product.availableUntil || +now < Date.parse(product.availableUntil));
}
export const sortedCategories = (categories: CompanionCategory[]) => categories.filter((c) => c.enabled).sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));
export function saleProducts(catalog: Pick<CatalogSnapshot, "products" | "categories">, now = new Date(), featured = false) {
  const enabled = new Set(sortedCategories(catalog.categories).map((c) => c.id));
  return catalog.products.filter((p) => isForSale(p, now) && enabled.has(p.category) && (!featured || p.featured))
    .sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));
}
export const companionById = (catalog: Pick<CatalogSnapshot, "products">, id: string) => catalog.products.find((p) => p.id === id);
export function resolveSelected(catalog: Pick<CatalogSnapshot, "products">, selected: string | null, ownedIds: string[]) {
  const item = selected && ownedIds.includes(selected) ? companionById(catalog, selected) : undefined;
  return item && item.status !== "draft" && item.assets.work && item.assets.idle && item.assets.sleep
    ? item : companionById(catalog, DEFAULT_COMPANION_ID) ?? defaultCompanion;
}

/** Caller holds the shared PostgreSQL catalog lock, including purchases. */
export async function atomicJsonWrite(filename: string, value: unknown) {
  const temporary = `${filename}.${randomUUID()}.tmp`;
  try {
    const handle = await fs.open(temporary, "wx", 0o600);
    try { await handle.writeFile(JSON.stringify(value, null, 2) + "\n"); await handle.sync(); }
    finally { await handle.close(); }
    await fs.rename(temporary, filename);
  } finally { await fs.unlink(temporary).catch(() => {}); }
}
export async function saveCatalogFile(kind: "products" | "categories", rows: unknown, expectedRevision: string) {
  const current = await readCatalog();
  if (expectedRevision !== current.revision) throw new Error("目录已被其他管理员修改，请重新载入后再保存。");
  const next = validateCatalog(kind === "products" ? rows : current.products, kind === "categories" ? rows : current.categories);
  await atomicJsonWrite(path.join(companionDataRoot(), kind === "products" ? "catalog.json" : "categories.json"), next[kind]);
  return { ...next, revision: revision(next.products, next.categories) };
}
