"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";
import type { DanmuHotItem, DanmuHotResponse, DanmuHotSort } from "@/lib/danmu-hot-types";

const tabs: Array<{ value: DanmuHotSort; label: string; description: string }> = [
  { value: "messages", label: "刷屏榜", description: "按累计发送次数排名" },
  { value: "likes", label: "点赞榜", description: "按站内点赞次数排名" },
  { value: "favorites", label: "我的收藏", description: "只在这台设备保存" },
];
const numberFormat = new Intl.NumberFormat("zh-CN");

export function DanmuHotBoard() {
  const [sort, setSort] = useState<DanmuHotSort>("messages");
  const [items, setItems] = useState<DanmuHotItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
  const [collectionNote, setCollectionNote] = useState("");
  const [interactionsEnabled, setInteractionsEnabled] = useState(true);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const acting = useRef(new Set<string>());

  const load = useCallback(async (nextSort: DanmuHotSort, signal?: AbortSignal) => {
    try {
      const response = await fetch(`/api/v1/danmu/hot?sort=${nextSort}`, { cache: "no-store", signal });
      const result = await response.json() as DanmuHotResponse;
      if (!response.ok || !result.enabled) throw new Error(result.error ?? "弹幕热榜暂时无法读取。");
      setItems(result.items);
      setCollectionNote(result.collectionNote);
      setInteractionsEnabled(result.interactionsEnabled);
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      setItems([]);
      setMessage(error instanceof Error ? error.message : "弹幕热榜暂时无法读取。");
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => void load(sort, controller.signal), 0);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [load, sort]);

  const react = async (item: DanmuHotItem, reaction: "like" | "favorite") => {
    const key = `${reaction}:${item.id}`;
    if (acting.current.has(key)) return;
    acting.current.add(key);
    const stateKey = reaction === "like" ? "likedByViewer" : "favoritedByViewer";
    const countKey = reaction === "like" ? "likeCount" : "favoriteCount";
    const active = !item[stateKey];
    const previous = items;
    setItems((current) => current.map((candidate) => candidate.id === item.id ? {
      ...candidate,
      [stateKey]: active,
      [countKey]: Math.max(0, candidate[countKey] + (active ? 1 : -1)),
    } : candidate).filter((candidate) => sort !== "favorites" || candidate.favoritedByViewer));
    setMessage("");
    try {
      const response = await fetch(`/api/v1/danmu/hot/${item.id}/reaction`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reaction, active }),
      });
      const result = await response.json() as { count?: number; error?: string };
      if (!response.ok || typeof result.count !== "number") throw new Error(result.error ?? "操作失败。");
      setItems((current) => current.map((candidate) => candidate.id === item.id ? { ...candidate, [countKey]: result.count } : candidate));
    } catch (error) {
      setItems(previous);
      setMessage(error instanceof Error ? error.message : "操作失败，请稍后再试。");
    } finally {
      acting.current.delete(key);
    }
  };

  const copyMessage = async (item: DanmuHotItem) => {
    try {
      await navigator.clipboard.writeText(item.content);
      setCopiedId(item.id);
      window.setTimeout(() => setCopiedId((current) => current === item.id ? null : current), 1600);
    } catch {
      setCopiedId(null);
      setMessage("复制失败，请手动选择弹幕文本。");
    }
  };

  return (
    <section className="hot-board" aria-labelledby="hot-board-title">
      <header className="hot-board-tabs">
        <div>
          <p>HALL OF FAME</p>
          <h2 id="hot-board-title">大家记住了哪些弹幕？</h2>
        </div>
        <div role="tablist" aria-label="选择弹幕热榜">
          {tabs.map((tab) => <button key={tab.value} type="button" role="tab" aria-selected={sort === tab.value} className={sort === tab.value ? "is-active" : ""} onClick={() => { setLoading(true); setMessage(""); setSort(tab.value); }}><strong>{tab.label}</strong><small>{tab.description}</small></button>)}
        </div>
      </header>

      {message ? <p className="hot-board-message" role="status">{message}</p> : null}
      {loading ? <div className="hot-board-empty">正在翻历史弹幕……</div> : items.length ? (
        <ol className="hot-board-list">
          {items.map((item, index) => <li key={item.id} className={index < 3 ? `is-top-${index + 1}` : ""}>
            <b className="hot-board-rank">{String(index + 1).padStart(2, "0")}</b>
            <div className="hot-board-copy">
              <strong>{item.content}</strong>
              <span>{numberFormat.format(item.totalMessageCount)} 次发送{item.activeSessionCount > 0 ? ` · 记录 ${numberFormat.format(item.activeSessionCount)} 场` : ""} · 最近 {item.lastSeenDate}</span>
            </div>
            <div className="hot-board-actions">
              <button type="button" className={`hot-board-copy-button${copiedId === item.id ? " is-copied" : ""}`} onClick={() => void copyMessage(item)} aria-label={copiedId === item.id ? "已复制弹幕" : `复制弹幕：${item.content}`} title={copiedId === item.id ? "已复制" : "复制弹幕"}>{copiedId === item.id ? <Check size={15} /> : <Copy size={15} />}</button>
              <button type="button" disabled={!interactionsEnabled} className={item.likedByViewer ? "is-active" : ""} aria-pressed={item.likedByViewer} onClick={() => void react(item, "like")}><span aria-hidden="true">♥</span>{numberFormat.format(item.likeCount)}</button>
              <button type="button" disabled={!interactionsEnabled} className={item.favoritedByViewer ? "is-active" : ""} aria-pressed={item.favoritedByViewer} onClick={() => void react(item, "favorite")}><span aria-hidden="true">★</span>{item.favoritedByViewer ? "已收藏" : "收藏"}</button>
            </div>
          </li>)}
        </ol>
      ) : <div className="hot-board-empty">{sort === "favorites" ? "还没有收藏弹幕，去另外两个榜挑几条吧。" : "精选弹幕正在赶来的路上。"}</div>}

      <footer><p>{collectionNote}</p><Link href="/danmu">看看这场直播正在刷什么 →</Link></footer>
    </section>
  );
}
