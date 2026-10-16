import { afterEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { companionSchema, companionStateSchema, validateCatalog } from "@/lib/companions/schema";
import { defaultCompanion, DEFAULT_COMPANION_ASSETS } from "@/lib/companions/types";
import { atomicJsonWrite, isForSale, readCatalog, resolveSelected, saleProducts, saveCatalogFile, sortedCategories } from "@/lib/companions/catalog";
import { uploadCompanionAsset, validatePublishedAssets } from "@/lib/companions/assets";
import sharp from "sharp";
const categories = [{ id: "daily", name: "日常", sortOrder: 20, enabled: true }, { id: "limited", name: "限定", sortOrder: 10, enabled: true }];
const product = { ...defaultCompanion, id: "pajama", price: 1200 };
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });
describe("companion visual state compatibility", () => {
  it.each([
    ["active", "active"], ["idle", "active"], ["work", "active"], ["sleep", "sleep"],
  ])("normalizes %s to %s", (input, expected) => {
    expect(companionStateSchema.parse(input)).toBe(expected);
  });
  it.each(["typing", "", null, undefined, 1])("rejects unknown visual state %s", (input) => {
    expect(companionStateSchema.safeParse(input).success).toBe(false);
  });
});
describe("companion catalog schema and queries", () => {
  it("validates catalog and rejects duplicate ids, missing/unknown categories and invalid scalar fields", () => {
    expect(validateCatalog([defaultCompanion, product], categories).products).toHaveLength(2);
    expect(() => validateCatalog([defaultCompanion, defaultCompanion], categories)).toThrow();
    expect(() => validateCatalog([defaultCompanion], [...categories, categories[0]])).toThrow();
    expect(() => validateCatalog([defaultCompanion, { ...product, category: "missing" }], categories)).toThrow();
    expect(() => validateCatalog([defaultCompanion], [{ ...categories[0], id: "mine" }])).toThrow();
    for (const patch of [{ id: "" }, { name: "" }, { price: -1 }, { price: 1.2 }, { sortOrder: -1 }, { status: "bad" }, { availableFrom: "yesterday" }]) expect(companionSchema.safeParse({ ...product, ...patch }).success).toBe(false);
  });
  it.each(["store", "active", "sleep"] as const)("requires %s for published and archived, permits incomplete drafts", (key) => {
    expect(companionSchema.safeParse({ ...product, assets: { ...product.assets, [key]: "" } }).success).toBe(false);
    expect(companionSchema.safeParse({ ...product, status: "archived", assets: { ...product.assets, [key]: "" } }).success).toBe(false);
    expect(companionSchema.safeParse({ ...product, status: "draft", assets: { ...product.assets, [key]: "" } }).success).toBe(true);
    const missing = { ...product.assets }; delete (missing as Partial<typeof missing>)[key];
    expect(companionSchema.safeParse({ ...product, assets: missing }).success).toBe(false);
  });
  it("uses active or legacy work artwork, keeps idle-only products available with the default awake image", () => {
    const idle = `/api/companion-assets/pajama/idle-${"a".repeat(64)}.webp`;
    const work = `/api/companion-assets/pajama/work-${"b".repeat(64)}.webp`;
    const active = `/api/companion-assets/pajama/active-${"c".repeat(64)}.webp`;
    for (const [input, expected] of [
      [{ idle, work }, work], [{ idle }, DEFAULT_COMPANION_ASSETS.active], [{ work }, work], [{ idle: "", work }, work],
      [{ active, idle, work }, active], [{ active }, active], [{ active: "", idle, work }, work],
      [{ active: idle, work }, work], [{ active: idle }, DEFAULT_COMPANION_ASSETS.active],
    ] as const) {
      const legacy = { ...product, assets: { store: product.assets.store, sleep: product.assets.sleep, ...input } };
      const normalized = validateCatalog([defaultCompanion, legacy], categories).products[1];
      expect(normalized.assets).toEqual({ store: product.assets.store, active: expected, sleep: product.assets.sleep });
      expect(saleProducts({ products: [normalized], categories })).toHaveLength(1);
    }
    expect(() => validateCatalog([defaultCompanion, { ...product, assets: { store: product.assets.store, sleep: product.assets.sleep } }], categories)).toThrow();
    const withDetail = { ...product, assets: { store: product.assets.store, idle, work, sleep: product.assets.sleep, storeDetail: product.assets.store } };
    expect(validateCatalog([defaultCompanion, withDetail], categories).products[1].assets.storeDetail).toBe(product.assets.store);
    const legacyDraft = { ...product, status: "draft", assets: { store: "", work: "", idle: "", sleep: "" } };
    expect(validateCatalog([defaultCompanion, legacyDraft], categories).products[1].assets).toEqual({ store: "", active: "", sleep: "" });
    expect(companionSchema.safeParse({ ...product, assets: { ...product.assets, idle, work } }).success).toBe(false);
  });
  it("excludes draft/archived and checks inclusive start/exclusive end", () => {
    const timed = { ...product, availableFrom: "2026-10-14T00:00:00Z", availableUntil: "2026-10-15T00:00:00Z" };
    expect(isForSale(timed, new Date("2026-10-13T23:59:59Z"))).toBe(false);
    expect(isForSale(timed, new Date(timed.availableFrom))).toBe(true);
    expect(isForSale(timed, new Date(timed.availableUntil))).toBe(false);
    expect(companionSchema.safeParse({ ...timed, availableUntil: timed.availableFrom }).success).toBe(false);
    const catalog = { products: [defaultCompanion, { ...product, status: "draft" as const }, { ...product, id: "archived", status: "archived" as const }], categories };
    expect(saleProducts(catalog).map((p) => p.id)).toEqual(["default"]);
  });
  it("queries featured and sorts extensible enabled categories", () => {
    expect(saleProducts({ products: [defaultCompanion, { ...product, featured: false }], categories }, new Date(), true).map((p) => p.id)).toEqual(["default"]);
    expect(sortedCategories([...categories, { id: "festival", name: "节日", sortOrder: 0, enabled: false }]).map((c) => c.id)).toEqual(["limited", "daily"]);
    expect(saleProducts({ products: [product], categories: [{ ...categories[0], enabled: false }] })).toHaveLength(0);
  });
  it("keeps default available and resolves missing, unowned, draft or broken selected assets", () => {
    for (const patch of [{ status: "archived" }, { price: 1 }, { availableUntil: "2026-10-15T00:00:00Z" }]) expect(companionSchema.safeParse({ ...defaultCompanion, ...patch }).success).toBe(false);
    expect(() => validateCatalog([product], categories)).toThrow();
    expect(resolveSelected({ products: [defaultCompanion, product] }, "missing", ["missing"]).id).toBe("default");
    expect(resolveSelected({ products: [defaultCompanion, product] }, product.id, []).id).toBe("default");
    expect(resolveSelected({ products: [{ ...product, assets: { ...product.assets, active: "" } }] }, product.id, [product.id]).id).toBe("default");
    expect(resolveSelected({ products: [{ ...product, status: "archived" }] }, product.id, [product.id]).id).toBe(product.id);
    expect(resolveSelected({ products: [{ ...product, status: "draft" }] }, product.id, [product.id]).id).toBe("default");
  });
});
describe("atomic persisted catalog and uploaded raster assets", () => {
  it("seeds once, preserves administrator data, detects stale revisions and leaves old file readable on rename failure", async () => {
    const directory = await fs.mkdtemp(join(tmpdir(), "companion-catalog-"));
    vi.stubEnv("COMPANION_DATA_DIR", directory);
    const first = await readCatalog();
    const modified = first.products.map((p) => ({ ...p, name: "管理员牛崽" }));
    const next = await saveCatalogFile("products", modified, first.revision);
    expect((await readCatalog()).products[0].name).toBe("管理员牛崽");
    await expect(saveCatalogFile("products", modified, first.revision)).rejects.toThrow("重新载入");
    vi.spyOn(fs, "rename").mockRejectedValueOnce(new Error("disk failure"));
    await expect(saveCatalogFile("products", first.products, next.revision)).rejects.toThrow("disk failure");
    expect((await readCatalog()).products[0].name).toBe("管理员牛崽");
    expect((await fs.readdir(directory)).some((f) => f.endsWith(".tmp"))).toBe(false);
    vi.restoreAllMocks();
    await fs.rm(directory, { recursive: true, force: true });
  });
  it("a failed temp write cannot truncate the live file", async () => {
    const directory = await fs.mkdtemp(join(tmpdir(), "companion-write-"));
    const file = join(directory, "catalog.json"); await fs.writeFile(file, "old");
    vi.spyOn(fs, "open").mockRejectedValueOnce(new Error("full disk"));
    await expect(atomicJsonWrite(file, [])).rejects.toThrow();
    expect(await fs.readFile(file, "utf8")).toBe("old");
    vi.restoreAllMocks(); await fs.rm(directory, { recursive: true, force: true });
  });
  it("allows independent store size, enforces scene alpha and matching canvases, hashes replacements", async () => {
    const directory = await fs.mkdtemp(join(tmpdir(), "companion-assets-")); vi.stubEnv("COMPANION_DATA_DIR", directory);
    async function png(width: number, height: number, alpha = true) { return new File([new Uint8Array(await sharp({ create: { width, height, channels: alpha ? 4 : 3, background: { r: 150, g: 160, b: 120, alpha: 0.5 } } }).png().toBuffer())], "image.png", { type: "image/png" }); }
    const assets = { ...DEFAULT_COMPANION_ASSETS };
    for (const key of ["store", "active", "sleep"] as const) assets[key] = (await uploadCompanionAsset("pajama", key, await png(key === "store" ? 300 : 512, key === "store" ? 400 : 512))).url;
    await validatePublishedAssets({ ...product, assets });
    await expect(uploadCompanionAsset("pajama", "active", await png(512, 512, false))).rejects.toThrow("透明");
    // Historical files remain readable; only legacy work supplies awake artwork.
    for (const oldKey of ["idle", "work"]) {
      const oldUrl = assets.active.replace("/active-", `/${oldKey}-`);
      await fs.copyFile(join(directory, "assets", "pajama", assets.active.split("/").at(-1)!), join(directory, "assets", "pajama", oldUrl.split("/").at(-1)!));
      const validation = validatePublishedAssets({ ...product, assets: { ...assets, active: oldUrl } });
      if (oldKey === "work") await validation;
      else await expect(validation).rejects.toThrow("用途不匹配");
      await expect(validatePublishedAssets({ ...product, assets: { ...assets, sleep: oldUrl } })).rejects.toThrow("用途不匹配");
      const imageRoute = await import("@/app/api/companion-assets/[id]/[file]/route");
      const response = await imageRoute.GET(new Request(`http://localhost${oldUrl}`), { params: Promise.resolve({ id: "pajama", file: oldUrl.split("/").at(-1)! }) });
      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toBe("image/webp");
    }
    const different = await uploadCompanionAsset("pajama", "sleep", await png(768, 512));
    expect(different.url).not.toBe(assets.sleep);
    await expect(validatePublishedAssets({ ...product, assets: { ...assets, sleep: different.url } })).rejects.toThrow("相同画布");
    await expect(uploadCompanionAsset("../bad", "store", await png(512, 512))).rejects.toThrow();
    await expect(uploadCompanionAsset("pajama", "store", new File(["bad"], "bad.png", { type: "image/png" }))).rejects.toThrow();
    await expect(uploadCompanionAsset("pajama", "store", new File(["bad"], "bad.svg", { type: "image/svg+xml" }))).rejects.toThrow();
    await fs.rm(directory, { recursive: true, force: true });
  });
});
