"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft } from "lucide-react";
import { AccountDialog, AccountLoginDialog } from "@/components/account-controls";
import type { Companion, CompanionStoreState } from "@/lib/companions/types";
import { CompanionCow } from "./companion-cow";
import { CompanionProductImage } from "./companion-product-image";
import { POINT_BALANCE_EVENT } from "@/lib/point-feedback";

export async function fetchCompanionStore(): Promise<CompanionStoreState> {
  const response = await fetch("/api/v1/companion/store", { cache: "no-store" });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "商店暂时无法载入。");
  return data;
}
export const previewTabs = [{ key: "store", name: "商品" }, { key: "active", name: "陪伴" }, { key: "sleep", name: "睡觉" }] as const;
export function CompanionPreview({ product, store = true }: { product: Companion; store?: boolean }) {
  const [tab, setTab] = useState<(typeof previewTabs)[number]["key"]>(store ? "store" : "active");
  return <div className="companion-preview">
    <div className="companion-preview-frame">
      {tab === "store" ? <CompanionProductImage src={product.assets.store} name={product.name} />
        : <CompanionCow state={tab} assets={product.assets} />}
    </div>
    <div className="companion-preview-tabs" role="group" aria-label="公仔预览状态">
      {previewTabs.filter((t) => store || t.key !== "store").map((t) => <button key={t.key} type="button" aria-pressed={tab === t.key} onClick={() => setTab(t.key)}>{t.name}</button>)}
    </div>
  </div>;
}
function forSale(product: Companion, now: number) {
  return product.status === "published" && (!product.availableFrom || Date.parse(product.availableFrom) <= now) && (!product.availableUntil || now < Date.parse(product.availableUntil));
}
export function CompanionStore({ onClose, onChanged }: { onClose: () => void; onChanged?: (data: CompanionStoreState, purchased?: boolean) => void }) {
  const [data, setData] = useState<CompanionStoreState | null>(null);
  const [tab, setTab] = useState("featured");
  const [detailId, setDetailId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [login, setLogin] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const inFlight = useRef(false);
  const requestNumber = useRef(0);
  const changed = useRef(onChanged);
  useEffect(() => { changed.current = onChanged; }, [onChanged]);
  const reload = useCallback(async () => {
    const number = ++requestNumber.current;
    try {
      const next = await fetchCompanionStore();
      if (number !== requestNumber.current) return;
      setData(next); setError(""); changed.current?.(next);
    } catch (e) { if (number === requestNumber.current) setError(e instanceof Error ? e.message : "载入失败。"); }
  }, []);
  useEffect(() => {
    let cancelled = false;
    void fetchCompanionStore().then((next) => { if (!cancelled) { setData(next); changed.current?.(next); } })
      .catch((e) => { if (!cancelled) setError(e instanceof Error ? e.message : "载入失败。"); });
    const focus = () => { if (!inFlight.current) void reload(); };
    const tick = setInterval(() => setNow(Date.now()), 30000);
    window.addEventListener("focus", focus);
    window.addEventListener(POINT_BALANCE_EVENT, focus);
    return () => { cancelled = true; clearInterval(tick); window.removeEventListener("focus", focus); window.removeEventListener(POINT_BALANCE_EVENT, focus); };
  }, [reload]);
  const ownedIds = new Set(data?.ownership.map((o) => o.companionId));
  const detail = data?.products.find((p) => p.id === detailId);
  const owned = detail && ownedIds.has(detail.id);
  const selected = detail && data?.selectedCompanionId === detail.id && data.authenticated;
  const canBuy = detail && forSale(detail, now) && data?.categories.some((c) => c.id === detail.category);
  async function act(action: "purchase" | "equip") {
    if (!detail || inFlight.current) return;
    inFlight.current = true; requestNumber.current++; setBusy(true); setError("");
    try {
      const response = await fetch(`/api/v1/companion/store/${action}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ companionId: detail.id }) });
      const next = await response.json();
      if (!response.ok) { if (response.status === 401) setLogin(true); throw new Error(next.error || "操作失败。"); }
      setData(next); changed.current?.(next, action === "purchase"); setConfirm(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : "操作失败，请重试。"); setConfirm(false);
      void fetchCompanionStore().then((next) => { setData(next); changed.current?.(next); }).catch(() => {});
    }
    finally { inFlight.current = false; setBusy(false); }
  }
  const products = (data?.products ?? []).filter((p) => tab === "mine" ? ownedIds.has(p.id) : forSale(p, now) && data?.categories.some((c) => c.id === p.category) && (tab === "featured" ? p.featured : p.category === tab))
    .sort((a, b) => tab === "mine"
      ? Number(b.id === data?.selectedCompanionId) - Number(a.id === data?.selectedCompanionId) || (data?.ownership.find((o) => o.companionId === b.id)?.acquiredAt ?? "").localeCompare(data?.ownership.find((o) => o.companionId === a.id)?.acquiredAt ?? "")
      : a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));
  return <section className="companion-store" aria-label="公仔商店">
    <header className="companion-store-header">
      <button type="button" disabled={busy} aria-label={detail ? "返回公仔商店" : "返回直播伴侣"} onClick={() => detail ? setDetailId(null) : onClose()}><ArrowLeft size={17} aria-hidden="true" />{detail ? "返回" : "公仔商店"}</button>
      <span>{data?.balance ?? "—"} 积分</span>
    </header>
    {error && <div className="companion-store-message" role="alert">{error} <button type="button" onClick={() => void reload()}>重试</button></div>}
    {data?.catalogUnavailable && <p className="companion-store-message" role="status">目录暂不可用，牛棚牛崽仍可陪伴你。</p>}
    {!data && !error && <p role="status">正在载入公仔…</p>}
    {detail ? <div className="companion-product-detail">
      <CompanionPreview key={detail.id} product={detail} />
      <h1>{detail.name}</h1><p className="companion-product-price">{owned ? selected ? "使用中" : "已拥有" : `${detail.price} 积分`}</p>
      <button type="button" className="companion-store-primary" disabled={busy || Boolean(selected) || (!owned && !canBuy)} onClick={() => {
        if (!data?.authenticated) setLogin(true);
        else if (owned) void act("equip");
        else setConfirm(true);
      }}>{busy ? "正在处理…" : selected ? "使用中" : owned ? "使用这个公仔" : canBuy ? "购买公仔" : "暂不可购买"}</button>
      {!owned && data?.balance !== null && data?.balance !== undefined && data.balance < detail.price && <p className="companion-store-message">积分不足，还差 {detail.price - data.balance} 积分</p>}
    </div> : data && <>
      <div className="companion-store-tabs" role="group" aria-label="公仔分类">
        {[{ id: "featured", name: "推荐" }, ...data.categories, { id: "mine", name: "我的" }].map((c) => <button key={c.id} type="button" aria-pressed={tab === c.id} onClick={() => { setTab(c.id); if (c.id === "mine" && !data.authenticated) setLogin(true); }}>{c.name}</button>)}
      </div>
      <div className="companion-store-grid">
        {products.map((p) => <button key={p.id} type="button" className="companion-product-card" onClick={() => { setDetailId(p.id); setError(""); }}>
          <CompanionProductImage src={p.assets.store} name={p.name} />
          <strong>{p.name}</strong><span>{ownedIds.has(p.id) ? data.selectedCompanionId === p.id ? "使用中" : "已拥有" : `${p.price} 积分`}</span>
          {!ownedIds.has(p.id) && data.balance !== null && data.balance < p.price && <small>积分不足</small>}
        </button>)}
      </div>
      {!products.length && <p className="companion-store-empty">{tab === "mine" && !data.authenticated ? "登录后查看我的公仔" : "这里暂时没有公仔"}</p>}
    </>}
    {confirm && detail && data && <AccountDialog title={`购买「${detail.name}」？`} onClose={() => { if (!busy) setConfirm(false); }}>
      <div className="companion-purchase-confirm"><p>需要 {detail.price} 积分</p><p>当前积分 {data.balance}</p><p>{data.balance !== null && data.balance >= detail.price ? `购买后剩余 ${data.balance - detail.price}` : "当前积分不足"}</p>
        <div><button type="button" disabled={busy} onClick={() => setConfirm(false)}>取消</button><button type="button" disabled={busy || data.balance === null || data.balance < detail.price} onClick={() => void act("purchase")}>{busy ? "购买中…" : "确认购买"}</button></div>
      </div>
    </AccountDialog>}
    {login && <AccountLoginDialog returnTo="/companion?store=1" onClose={() => { setLogin(false); void reload(); }} />}
  </section>;
}
