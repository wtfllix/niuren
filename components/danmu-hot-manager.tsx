"use client";

import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { Search, ChevronLeft, ChevronRight } from "lucide-react";
import type { AdminDanmuHotItem, DanmuHotStatus, DanmuHotSource } from "@/lib/danmu-hot-types";
import { shanghaiDate } from "@/lib/danmu/range";

const filters: Array<{ value: DanmuHotStatus; label: string }> = [
  { value: "pending", label: "待精选" }, { value: "published", label: "已收录" }, { value: "ignored", label: "已忽略" },
];

function windowLabel(index: number) {
  const time = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
  return `${time(index * 10)} - ${time((index + 1) * 10)}`;
}

export function DanmuHotManager() {
  const [status, setStatus] = useState<DanmuHotStatus>("pending");
  const [items, setItems] = useState<AdminDanmuHotItem[]>([]);
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [acting, setActing] = useState("");
  const [message, setMessage] = useState("");
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [preview, setPreview] = useState(false);
  const [date, setDate] = useState(() => shanghaiDate(new Date()));
  const [source, setSource] = useState<DanmuHotSource>("daily");
  const [offset, setOffset] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const scanController = useRef<AbortController | null>(null);
  useEffect(() => () => { scanController.current?.abort(); }, []);

  const load = useCallback(async (signal?: AbortSignal) => {
    try {
      const parameters = new URLSearchParams({ status, source, offset: String(offset) });
      if (date) parameters.set("date", date);
      if (search) parameters.set("q", search);
      const response = await fetch(`/api/manage/danmu-hot?${parameters}`, { cache: "no-store", signal });
      const result = await response.json() as { items?: AdminDanmuHotItem[]; preview?: boolean; hasMore?: boolean; error?: string };
      if (!response.ok || !result.items) throw new Error(result.error ?? "候选弹幕读取失败。");
      setItems(result.items);
      setHasMore(Boolean(result.hasMore));
      setDrafts(Object.fromEntries(result.items.map((item) => [item.id, item.content])));
      setPreview(Boolean(result.preview));
      setMessage("");
      return true;
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      setItems([]);
      setMessage(error instanceof Error ? error.message : "候选弹幕读取失败。");
      return false;
    } finally { if (!signal?.aborted) setLoading(false); }
  }, [search, status, date, source, offset]);

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => void load(controller.signal), 0);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [load]);

  const queryDay = async () => {
    if (acting || scanController.current || !date) return;
    setActing("import"); setMessage("");
    const controller = new AbortController();
    scanController.current = controller;
    try {
      if (preview) { await load(); return; }
      const parameters = new URLSearchParams({ date, source });
      if (source === "windows") parameters.set("batch", "1");
      const response = await fetch(`/api/manage/danmu-hot?${parameters}`, { method: "POST", signal: controller.signal });
      if (response.status === 429) {
        const retry = response.headers.get("Retry-After");
        throw new Error(retry && /^\d{1,6}$/.test(retry) ? `请求过于频繁，请 ${retry} 秒后重试。` : "请求过于频繁，请稍后重试。");
      }
      if ([401, 403].includes(response.status)) throw new Error("管理权限已失效，请重新验证。");
      const result = await response.json() as { ok?: boolean; imported?: number; completed?: number; skipped?: number; total?: number; error?: string };
      if (!response.ok || !result.ok) throw new Error(result.error ?? "导入失败。");
      if (source === "windows") {
        if (!Number.isInteger(result.completed) || !Number.isInteger(result.skipped) || !Number.isInteger(result.total)
          || result.completed! < 0 || result.skipped! < 0 || result.total! > 144
          || result.completed! + result.skipped! !== result.total) throw new Error("批量查询结果无效，请刷新候选库确认。");
        if (!controller.signal.aborted && await load(controller.signal)) setMessage(result.skipped
          ? `分时查询结束，已保存 ${result.completed} 个时段，${result.skipped} 个时段因采集缺口或原始数据不可用未更新，结果可能不完整。`
          : `分时查询完成，已保存 ${result.completed} 个时段（北京时间已结束的十分钟时段）。`);
      } else if (await load()) setMessage(`${date} 查询完成，共 ${result.imported ?? 0} 条有效弹幕。`);
    } catch (error) {
      if (!controller.signal.aborted) {
        await load(controller.signal);
        if (!controller.signal.aborted) setMessage(`${error instanceof Error ? error.message : "导入失败。"}${source === "windows" ? " 可刷新候选库确认结果后重试。" : ""}`);
      }
    }
    finally { if (!controller.signal.aborted) setActing(""); scanController.current = null; }
  };

  const review = async (item: AdminDanmuHotItem, nextStatus: DanmuHotStatus) => {
    if (acting) return;
    setActing(item.id); setMessage("");
    try {
      const response = await fetch("/api/manage/danmu-hot", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "review", id: item.id, status: nextStatus, displayContent: drafts[item.id] ?? item.content }) });
      const result = await response.json() as { ok?: boolean; error?: string };
      if (!response.ok || !result.ok) throw new Error(result.error ?? "更新失败。");
      await load();
      setMessage(nextStatus === "published" ? "已收录到公开热榜。" : nextStatus === "ignored" ? "已忽略这条候选。" : "已退回待精选。");
    } catch (error) { setMessage(error instanceof Error ? error.message : "更新失败。"); }
    finally { setActing(""); }
  };

  const merge = async (item: AdminDanmuHotItem) => {
    const targetId = window.prompt("输入要合并到的主条目 ID：");
    if (!targetId || acting) return;
    setActing(item.id); setMessage("");
    try {
      const response = await fetch("/api/manage/danmu-hot", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "merge", sourceId: item.id, targetId: targetId.trim() }) });
      const result = await response.json() as { ok?: boolean; error?: string };
      if (!response.ok || !result.ok) throw new Error(result.error ?? "合并失败。");
      await load();
      setMessage("弹幕变体及其点赞、收藏已经合并。");
    } catch (error) { setMessage(error instanceof Error ? error.message : "合并失败。"); }
    finally { setActing(""); }
  };

  const submitSearch = (event: FormEvent) => { event.preventDefault(); if (search === query.trim()) return; setOffset(0); setLoading(true); setItems([]); setMessage(""); setSearch(query.trim()); };

  return <section className="hot-manager">
    <div className="hot-manager-modes" role="group" aria-label="候选来源">
      {([['daily', '当天高频'], ['windows', '分时热门']] as const).map(([value, label]) => <button type="button" key={value} aria-pressed={source === value} disabled={Boolean(acting) || loading} onClick={() => { if (source === value) return; setSource(value); setOffset(0); setItems([]); setLoading(true); if (!date) setDate(shanghaiDate(new Date())); }}>{label}</button>)}
    </div>
    <div className="hot-manager-toolbar">
      <div>{filters.map((filter) => <button key={filter.value} aria-pressed={status === filter.value} disabled={Boolean(acting) || loading} type="button" className={status === filter.value ? "is-active" : ""} onClick={() => { if (status === filter.value) return; setOffset(0); setLoading(true); setItems([]); setMessage(""); setStatus(filter.value); }}>{filter.label}</button>)}</div>
      <label className="hot-manager-date">日期（北京时间）<input type="date" value={date} max={shanghaiDate(new Date())} disabled={Boolean(acting)} onChange={(event) => { if (date === event.target.value) return; setOffset(0); setLoading(true); setItems([]); setDate(event.target.value); }} /></label>
      <form onSubmit={submitSearch}><input aria-label="搜索弹幕文案" disabled={Boolean(acting)} value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索弹幕文案" maxLength={100} /><button className="hot-manager-search" type="submit" aria-label="搜索" title="搜索" disabled={Boolean(acting) || loading}><Search size={16} aria-hidden="true" /></button></form>
      <button className="is-import" type="button" disabled={Boolean(acting) || loading || !date || (preview && source === "windows")} onClick={() => void queryDay()}>{acting === "import" ? "查询中…" : source === "windows" ? "查询分时热门" : "查询当天弹幕"}</button>
    </div>
    {acting === "import" && source === "windows" ? <div className="hot-manager-progress" role="status"><progress aria-label="分时查询进度" /><span>正在获取并保存分时统计…</span></div> : null}
    {message ? <p className="manager-message is-warning" role="status">{message}</p> : null}
    {preview ? <p className="manager-message is-warning" role="status">本地预览正在直接读取监听器数据；尚未入库，管理操作暂不可用。</p> : null}
    {loading ? <div className="manager-empty">正在读取候选库……</div> : items.length ? <div className="hot-manager-list">{items.map((item) => <article key={item.id}>
      <header><strong>{item.dayCountExact === false && date ? "至少 " : ""}{(item.dayMessageCount ?? item.totalMessageCount).toLocaleString("zh-CN")} 次{date ? "当天发送" : "已记录发送"}</strong><span>{date || `${item.firstSeenDate}—${item.lastSeenDate}`}</span></header>
      {item.peakWindowIndex !== undefined ? <p className="hot-manager-peak">已记录最热十分钟 {item.peakMessageCount?.toLocaleString("zh-CN")} 次 · {windowLabel(item.peakWindowIndex)}</p> : null}
      <textarea aria-label="公开展示文案" value={drafts[item.id] ?? item.content} maxLength={1000} onChange={(event) => setDrafts((current) => ({ ...current, [item.id]: event.target.value }))} />
      <details><summary>{item.variants.length} 个文本变体 · 条目 ID</summary><code>{item.id}</code>{item.variants.map((variant) => <p key={variant.id}>{variant.content}</p>)}</details>
      <footer>
        {status !== "published" ? <button className="is-publish" type="button" disabled={Boolean(acting) || preview} onClick={() => void review(item, "published")}>收录</button> : null}
        {status !== "pending" ? <button type="button" disabled={Boolean(acting) || preview} onClick={() => void review(item, "pending")}>退回候选</button> : null}
        {status !== "ignored" ? <button className="is-ignore" type="button" disabled={Boolean(acting) || preview} onClick={() => void review(item, "ignored")}>忽略</button> : null}
        <button type="button" disabled={Boolean(acting) || preview} onClick={() => void merge(item)}>合并到其他条目</button>
      </footer>
    </article>)}</div> : <div className="manager-empty">这个分类里还没有弹幕。</div>}
    <nav className="hot-manager-pages" aria-label="候选分页"><button type="button" aria-label="上一页" title="上一页" disabled={offset === 0 || loading || Boolean(acting)} onClick={() => { setOffset(Math.max(0, offset - 100)); setLoading(true); setItems([]); }}><ChevronLeft size={18} /></button><span>第 {offset / 100 + 1} 页</span><button type="button" aria-label="下一页" title="下一页" disabled={!hasMore || loading || Boolean(acting)} onClick={() => { setOffset(offset + 100); setLoading(true); setItems([]); }}><ChevronRight size={18} /></button></nav>
  </section>;
}
