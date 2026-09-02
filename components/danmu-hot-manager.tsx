"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import type { AdminDanmuHotItem, DanmuHotStatus } from "@/lib/danmu-hot-types";

const filters: Array<{ value: DanmuHotStatus; label: string }> = [
  { value: "pending", label: "待精选" }, { value: "published", label: "已收录" }, { value: "ignored", label: "已忽略" },
];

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

  const load = useCallback(async (signal?: AbortSignal) => {
    try {
      const parameters = new URLSearchParams({ status });
      if (search) parameters.set("q", search);
      const response = await fetch(`/api/manage/danmu-hot?${parameters}`, { cache: "no-store", signal });
      const result = await response.json() as { items?: AdminDanmuHotItem[]; preview?: boolean; error?: string };
      if (!response.ok || !result.items) throw new Error(result.error ?? "候选弹幕读取失败。");
      setItems(result.items);
      setDrafts(Object.fromEntries(result.items.map((item) => [item.id, item.content])));
      setPreview(Boolean(result.preview));
      setMessage("");
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      setMessage(error instanceof Error ? error.message : "候选弹幕读取失败。");
    } finally { if (!signal?.aborted) setLoading(false); }
  }, [search, status]);

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => void load(controller.signal), 0);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [load]);

  const importToday = async () => {
    if (acting) return;
    setActing("import"); setMessage("");
    try {
      const response = await fetch("/api/manage/danmu-hot", { method: "POST" });
      const result = await response.json() as { ok?: boolean; imported?: number; date?: string; error?: string };
      if (!response.ok || !result.ok) throw new Error(result.error ?? "导入失败。");
      setMessage(`已更新 ${result.date} 的 Top ${result.imported ?? 0} 快照。`);
      await load();
    } catch (error) { setMessage(error instanceof Error ? error.message : "导入失败。"); }
    finally { setActing(""); }
  };

  const review = async (item: AdminDanmuHotItem, nextStatus: DanmuHotStatus) => {
    if (acting) return;
    setActing(item.id); setMessage("");
    try {
      const response = await fetch("/api/manage/danmu-hot", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "review", id: item.id, status: nextStatus, displayContent: drafts[item.id] ?? item.content }) });
      const result = await response.json() as { ok?: boolean; error?: string };
      if (!response.ok || !result.ok) throw new Error(result.error ?? "更新失败。");
      setItems((current) => current.filter((candidate) => candidate.id !== item.id));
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
      setItems((current) => current.filter((candidate) => candidate.id !== item.id));
      setMessage("弹幕变体及其点赞、收藏已经合并。");
    } catch (error) { setMessage(error instanceof Error ? error.message : "合并失败。"); }
    finally { setActing(""); }
  };

  const submitSearch = (event: FormEvent) => { event.preventDefault(); setLoading(true); setMessage(""); setSearch(query.trim()); };

  return <section className="hot-manager">
    <div className="hot-manager-toolbar">
      <div>{filters.map((filter) => <button key={filter.value} type="button" className={status === filter.value ? "is-active" : ""} onClick={() => { setLoading(true); setMessage(""); setStatus(filter.value); }}>{filter.label}</button>)}</div>
      <form onSubmit={submitSearch}><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索弹幕文案" maxLength={100} /><button type="submit">搜索</button></form>
      <button className="is-import" type="button" disabled={Boolean(acting) || preview} onClick={() => void importToday()}>{acting === "import" ? "导入中…" : preview ? "预览模式" : "更新今日 Top 50"}</button>
    </div>
    {message ? <p className="manager-message is-warning" role="status">{message}</p> : null}
    {preview ? <p className="manager-message is-warning" role="status">本地预览正在直接读取监听器数据；尚未入库，管理操作暂不可用。</p> : null}
    {loading ? <div className="manager-empty">正在读取候选库……</div> : items.length ? <div className="hot-manager-list">{items.map((item) => <article key={item.id}>
      <header><strong>{item.totalMessageCount.toLocaleString("zh-CN")} 次发送</strong><span>出现 {item.activeDayCount} 天 · {item.firstSeenDate}—{item.lastSeenDate}</span></header>
      <textarea aria-label="公开展示文案" value={drafts[item.id] ?? item.content} maxLength={1000} onChange={(event) => setDrafts((current) => ({ ...current, [item.id]: event.target.value }))} />
      <details><summary>{item.variants.length} 个文本变体 · 条目 ID</summary><code>{item.id}</code>{item.variants.map((variant) => <p key={variant.id}>{variant.content}</p>)}</details>
      <footer>
        {status !== "published" ? <button className="is-publish" type="button" disabled={Boolean(acting) || preview} onClick={() => void review(item, "published")}>收录</button> : null}
        {status !== "pending" ? <button type="button" disabled={Boolean(acting) || preview} onClick={() => void review(item, "pending")}>退回候选</button> : null}
        {status !== "ignored" ? <button className="is-ignore" type="button" disabled={Boolean(acting) || preview} onClick={() => void review(item, "ignored")}>忽略</button> : null}
        <button type="button" disabled={Boolean(acting) || preview} onClick={() => void merge(item)}>合并到其他条目</button>
      </footer>
    </article>)}</div> : <div className="manager-empty">这个分类里还没有弹幕。</div>}
  </section>;
}
