"use client";
import { useCallback, useEffect, useState } from "react";
import { Plus, RotateCw } from "lucide-react";
import type { Companion, CompanionCategory, CompanionAssetKey } from "@/lib/companions/types";
import { DEFAULT_COMPANION_ID } from "@/lib/companions/types";
import { CompanionThemeScope, CompanionThemeToggle } from "./companion-theme-scope";
import { CompanionPreview } from "./companion-store";
import { CompanionProductImage } from "./companion-product-image";

type ManageState = { products: Companion[]; categories: CompanionCategory[]; revision: string; records: { user_id: string; user_name: string; public_number: string; companion_id: string; price_paid: number; acquired_at: string }[]; page: number; hasMore: boolean };
const emptyProduct = (category: string): Companion => ({ id: "", name: "", description: null, category, tags: [], price: 0, featured: false, sortOrder: 10, status: "draft", availableFrom: null, availableUntil: null, assets: { store: "", active: "", sleep: "" } });
const statusNames = { draft: "草稿", published: "已发布", archived: "已归档" };
async function requestJson(url: string, init?: RequestInit) {
  const response = await fetch(url, { cache: "no-store", ...init });
  const body = await response.json();
  if (!response.ok) throw new Error(body.error || "请求失败。");
  return body;
}
export function CompanionManager() {
  const [data, setData] = useState<ManageState | null>(null);
  const [section, setSection] = useState("products");
  const [filter, setFilter] = useState("all");
  const [editing, setEditing] = useState<{ originalId: string | null; revision: string; product: Companion } | null>(null);
  const [category, setCategory] = useState<CompanionCategory | null>(null);
  const [categoryRevision, setCategoryRevision] = useState("");
  const [categoryOriginalId, setCategoryOriginalId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const reload = useCallback(async (page = 1) => {
    try { setData(await requestJson(`/api/manage/companions?page=${page}`)); }
    catch (e) { setError(e instanceof Error ? e.message : "载入失败。"); }
  }, []);
  useEffect(() => {
    let cancelled = false;
    void requestJson("/api/manage/companions?page=1").then((next) => { if (!cancelled) setData(next); })
      .catch((e) => { if (!cancelled) setError(e instanceof Error ? e.message : "载入失败。"); });
    return () => { cancelled = true; };
  }, []);
  async function save(body: unknown) {
    setBusy(true); setError(""); setMessage("");
    try {
      await requestJson("/api/manage/companions", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      setEditing(null); setCategory(null); setMessage("已保存"); await reload();
    } catch (e) { setError(e instanceof Error ? e.message : "保存失败。"); }
    finally { setBusy(false); }
  }
  function patchProduct(patch: Partial<Companion>) { setEditing((old) => old ? { ...old, product: { ...old.product, ...patch } } : null); }
  async function upload(key: CompanionAssetKey, file: File) {
    if (!editing) return;
    setBusy(true); setError("");
    try {
      const form = new FormData(); form.set("companionId", editing.product.id); form.set("key", key); form.set("file", file);
      const result = await requestJson("/api/manage/companions/assets", { method: "POST", body: form });
      patchProduct({ assets: { ...editing.product.assets, [key]: result.url } });
    } catch (e) { setError(e instanceof Error ? e.message : "上传失败。"); }
    finally { setBusy(false); }
  }
  const product = editing?.product;
  const idLocked = Boolean(product && (product.id === DEFAULT_COMPANION_ID || product.status !== "draft" || product.publishedOnce));
  function timeValue(value: string | null) {
    if (!value) return "";
    const date = new Date(value); date.setMinutes(date.getMinutes() - date.getTimezoneOffset()); return date.toISOString().slice(0, 16);
  }
  return <div className="companion-manager">
    <div className="companion-manager-toolbar">
      <div className="companion-manager-tabs" role="group" aria-label="公仔商店管理模块">
        <button className="companion-manager-tab" aria-pressed={section === "products"} onClick={() => setSection("products")}>商品管理</button>
        <button className="companion-manager-tab" aria-pressed={section === "categories"} onClick={() => setSection("categories")}>分类管理</button>
        <button className="companion-manager-tab" aria-pressed={section === "records"} onClick={() => { setSection("records"); void reload(); }}>购买记录</button>
      </div>
      <div className="companion-manager-toolbar-actions">
        <button className="companion-manager-button" disabled={busy} onClick={() => void reload(data?.page)}><RotateCw size={16} strokeWidth={1.8} aria-hidden="true" />重新载入</button>
        {data && section === "products" && <button className="companion-manager-button is-primary" disabled={busy} onClick={() => setEditing({ originalId: null, revision: data.revision, product: emptyProduct(data.categories[0]?.id ?? "") })}><Plus size={17} strokeWidth={1.8} aria-hidden="true" />新增公仔</button>}
      </div>
    </div>
    {error && <p role="alert" className="account-error">{error}</p>}{message && <p role="status">{message}</p>}
    {!data && <p>正在载入…</p>}
    {data && section === "products" && <>
      <section className="companion-manager-panel" aria-label="商品列表">
      <div className="companion-manager-filter"><label>状态<select value={filter} onChange={(e) => setFilter(e.target.value)}><option value="all">全部</option>{Object.entries(statusNames).map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label></div>
      <div className="companion-manager-table"><table className="companion-manager-products-table"><thead><tr><th scope="col">主图 / 名称 / ID</th><th scope="col">分类 / 价格</th><th scope="col">状态 / 推荐</th><th scope="col">限定时间</th><th scope="col">操作</th></tr></thead><tbody>
        {data.products.filter((p) => filter === "all" || p.status === filter).sort((a, b) => a.sortOrder - b.sortOrder).map((p) => <tr key={p.id}>
          <td><div className="companion-manager-product"><CompanionProductImage src={p.assets.store} name={p.name} /><span className="companion-manager-product-copy"><strong>{p.name}</strong><small>{p.id}</small></span></div></td>
          <td><div className="companion-manager-cell-stack"><span>{data.categories.find((c) => c.id === p.category)?.name}</span><span className="companion-manager-price">{p.price} 积分</span></div></td>
          <td><div className="companion-manager-cell-stack"><span className="companion-manager-status" data-status={p.status}>{statusNames[p.status]}</span><span className="companion-manager-secondary">{p.featured ? "featured" : "—"}</span></div></td>
          <td><div className="companion-manager-cell-stack companion-manager-time"><span>{p.availableFrom ? new Date(p.availableFrom).toLocaleString() : "不限"}</span><span className="companion-manager-secondary">{p.availableUntil ? new Date(p.availableUntil).toLocaleString() : "不限"}</span></div></td>
          <td><div className="companion-manager-row-actions"><button className="companion-manager-button is-small" disabled={busy} onClick={() => setEditing({ originalId: p.id, revision: data.revision, product: structuredClone(p) })}>编辑</button>{p.status === "draft" && <button className="companion-manager-button is-small" disabled={busy} onClick={() => void save({ action: "product", originalId: p.id, product: { ...p, status: "published" }, revision: data.revision })}>发布</button>}{p.status === "published" && p.id !== DEFAULT_COMPANION_ID && <button className="companion-manager-button is-small" disabled={busy} onClick={() => void save({ action: "product", originalId: p.id, product: { ...p, status: "archived" }, revision: data.revision })}>归档</button>}</div></td>
        </tr>)}
      </tbody></table></div>
      </section>
      {product && editing && <form key={editing.originalId ?? "new"} className="companion-manager-editor" onSubmit={(e) => {
        e.preventDefault();
        const tags = String(new FormData(e.currentTarget).get("tags") || "").split(/[,，]/).map((t) => t.trim()).filter(Boolean);
        void save({ action: "product", ...editing, product: { ...product, tags } });
      }}>
        <h2>{editing.originalId ? "编辑公仔" : "新增公仔"}</h2>
        <fieldset disabled={busy}><div className="companion-manager-fields">
          <label>公仔名称<input required maxLength={60} value={product.name} onChange={(e) => patchProduct({ name: e.target.value })} /></label>
          <label>公仔 ID<input required pattern="[a-z0-9]+(-[a-z0-9]+)*" maxLength={64} disabled={idLocked} value={product.id} onChange={(e) => patchProduct({ id: e.target.value })} /></label>
          <label>分类<select value={product.category} onChange={(e) => patchProduct({ category: e.target.value })}>{data.categories.map((c) => <option key={c.id} value={c.id}>{c.name}{c.enabled ? "" : "（已禁用）"}</option>)}</select></label>
          <label>价格（积分）<input type="number" required min={0} step={1} disabled={product.id === DEFAULT_COMPANION_ID} value={product.price} onChange={(e) => patchProduct({ price: Number(e.target.value) })} /></label>
          <label>排序<input type="number" required min={0} step={1} value={product.sortOrder} onChange={(e) => patchProduct({ sortOrder: Number(e.target.value) })} /></label>
          <label>状态<select value={product.status} disabled={product.id === DEFAULT_COMPANION_ID} onChange={(e) => patchProduct({ status: e.target.value as Companion["status"] })}>{Object.entries(statusNames).filter(([id]) => id !== "draft" || !product.publishedOnce).map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>
          <label>开始时间<input type="datetime-local" disabled={product.id === DEFAULT_COMPANION_ID} value={timeValue(product.availableFrom)} onChange={(e) => patchProduct({ availableFrom: e.target.value ? new Date(e.target.value).toISOString() : null })} /></label>
          <label>结束时间<input type="datetime-local" disabled={product.id === DEFAULT_COMPANION_ID} value={timeValue(product.availableUntil)} onChange={(e) => patchProduct({ availableUntil: e.target.value ? new Date(e.target.value).toISOString() : null })} /></label>
          <label>tags（逗号分隔）<input name="tags" defaultValue={product.tags.join(",")} /></label>
          <label><input type="checkbox" checked={product.featured} onChange={(e) => patchProduct({ featured: e.target.checked })} />推荐 featured</label>
        </div>
        <h3>商品展示图</h3><AssetInput assetKey="store" url={product.assets.store} disabled={!product.id} upload={upload} />
        <h3>实际陪伴插画</h3><p>清醒、睡觉须带透明通道，两张画布尺寸一致；桌面基线固定在画布底部约 7.5%，人物比例与锚点须一致。上传后请切换预览确认。商品图可使用独立尺寸与干净背景。</p>
        {(["active", "sleep"] as const).map((key) => <AssetInput key={key} assetKey={key} url={product.assets[key]} disabled={!product.id} upload={upload} />)}
        <div className="companion-manager-form-actions"><button className="companion-manager-button is-primary" type="submit">保存公仔</button><button className="companion-manager-button" type="button" onClick={() => setEditing(null)}>取消</button></div>
        </fieldset>
        <CompanionThemeScope className="companion-manager-preview">
          <div className="companion-manager-preview-heading"><h3>商品展示预览</h3><CompanionThemeToggle /></div>
          <CompanionProductImage src={product.assets.store} name={product.name} />
          <h3>实际陪伴预览</h3>
          {product.assets.active && product.assets.sleep ? <CompanionPreview key={product.id} product={product} store={false} /> : <p>上传两张实际陪伴插画后可检查舞台预览。</p>}
        </CompanionThemeScope>
      </form>}
    </>}
    {data && section === "categories" && <section className="companion-manager-panel" aria-label="分类列表">
      <button className="companion-manager-button is-primary" onClick={() => { setCategory({ id: "", name: "", sortOrder: 10, enabled: true }); setCategoryOriginalId(null); setCategoryRevision(data.revision); }}><Plus size={17} strokeWidth={1.8} aria-hidden="true" />新增分类</button>
      {data.categories.slice().sort((a, b) => a.sortOrder - b.sortOrder).map((c) => <p className="companion-manager-category-row" key={c.id}><span>{c.name} · {c.id} · 排序 {c.sortOrder} · {c.enabled ? "启用" : "禁用"}</span> <button className="companion-manager-button is-small" onClick={() => { setCategory(c); setCategoryOriginalId(c.id); setCategoryRevision(data.revision); }}>编辑</button></p>)}
      <p className="companion-manager-secondary">分类使用禁用保留引用；已拥有商品仍可查看和装备。</p>
      {category && <form onSubmit={(e) => { e.preventDefault(); void save({ action: "category", originalId: categoryOriginalId, category, revision: categoryRevision }); }}><fieldset disabled={busy} className="companion-manager-fields">
        <label>ID<input required pattern="[a-z0-9]+(-[a-z0-9]+)*" disabled={Boolean(categoryOriginalId)} value={category.id} onChange={(e) => setCategory({ ...category, id: e.target.value })} /></label><label>名称<input required value={category.name} onChange={(e) => setCategory({ ...category, name: e.target.value })} /></label><label>排序<input type="number" min={0} required value={category.sortOrder} onChange={(e) => setCategory({ ...category, sortOrder: Number(e.target.value) })} /></label><label><input type="checkbox" checked={category.enabled} onChange={(e) => setCategory({ ...category, enabled: e.target.checked })} />启用</label><div className="companion-manager-form-actions"><button className="companion-manager-button is-primary" type="submit">保存分类</button><button className="companion-manager-button" type="button" onClick={() => setCategory(null)}>取消</button></div>
      </fieldset></form>}
    </section>}
    {data && section === "records" && <section className="companion-manager-panel" aria-label="购买记录列表"><div className="companion-manager-table"><table><thead><tr><th scope="col">用户</th><th scope="col">公仔</th><th scope="col">price_paid</th><th scope="col">购买时间</th></tr></thead><tbody>{data.records.map((r) => <tr key={`${r.user_id}:${r.companion_id}`}><td>{r.user_name} · NIU {r.public_number}</td><td>{data.products.find((p) => p.id === r.companion_id)?.name ?? r.companion_id}</td><td>{r.price_paid}</td><td>{new Date(r.acquired_at).toLocaleString()}</td></tr>)}</tbody></table></div><div className="companion-manager-pagination"><button className="companion-manager-button" disabled={data.page <= 1} onClick={() => void reload(data.page - 1)}>上一页</button><span>第 {data.page} 页</span><button className="companion-manager-button" disabled={!data.hasMore} onClick={() => void reload(data.page + 1)}>下一页</button></div></section>}
  </div>;
}
function AssetInput({ assetKey, url, disabled, upload }: { assetKey: CompanionAssetKey; url: string; disabled: boolean; upload: (key: CompanionAssetKey, file: File) => Promise<void> }) {
  const label = { store: "Store · 商店主图", active: "Active · 清醒陪伴", sleep: "Sleep · 睡觉" }[assetKey];
  const description = { store: "商城商品展示图", active: "直播伴侣清醒、陪伴用户时使用", sleep: "长时间无操作进入睡眠时使用" }[assetKey];
  return <label className="companion-manager-asset">{label}<span>{description}</span><input type="file" accept="image/png,image/webp" disabled={disabled} onChange={(e) => { const file = e.target.files?.[0]; if (file) void upload(assetKey, file); e.target.value = ""; }} /><small>{url || "尚未上传"}</small></label>;
}
