"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";
import type { DanmuRealtimeTopMessagesResponse } from "@/lib/danmu/types";

type Item = DanmuRealtimeTopMessagesResponse["windows"][number]["items"][number];
const numbers = new Intl.NumberFormat("zh-CN");

function CompanionDanmuRow({ item }: { item: Item }) {
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  async function copy() {
    try {
      await navigator.clipboard.writeText(item.content);
      setFailed(false);
      setCopied(true);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), 1400);
    } catch { setFailed(true); }
  }
  return <li className={`companion-danmu-row${copied ? " is-copied" : ""}`}>
    <span className="companion-rank" aria-label={`第 ${item.rank} 名`}>{String(item.rank).padStart(2, "0")}</span>
    <button type="button" className="companion-danmu-content" onClick={() => void copy()} title={item.content} aria-label={`复制：${item.content}`}><span className="companion-danmu-text">{item.content}</span></button>
    <span className="companion-count" title={`${item.messageCount} 次`} aria-label={`${item.messageCount} 次`}>{numbers.format(item.messageCount)}</span>
    <button type="button" className="companion-copy" aria-label="复制弹幕" title={copied ? "已复制" : "复制弹幕"} onClick={() => void copy()}>{copied ? <Check size={15} /> : <Copy size={14} />}</button>
    {failed && <div className="companion-copy-error"><p role="status">复制失败，请手动选择文本</p><textarea aria-label="手动复制完整弹幕" readOnly value={item.content} rows={2} onFocus={(event) => event.currentTarget.select()} /></div>}
  </li>;
}

export function CompanionDanmuSection({ windowName, active, items, loading }: {
  windowName: "1m" | "5m" | "10m"; active: boolean; items: Item[] | undefined; loading: boolean;
}) {
  const rows = items?.slice(0, 10) ?? [];
  const listId = `companion-top-${windowName}`;
  return <section className="companion-ranking" role="tabpanel" id={`companion-panel-${windowName}`} aria-labelledby={`companion-tab-${windowName}`}
    hidden={!active} tabIndex={0} data-window={windowName}>
    {rows.length ? <ol className="companion-danmu-list" id={listId}>{rows.map((item) => <CompanionDanmuRow key={item.content} item={item} />)}</ol>
      : <p id={listId} className="companion-empty">{loading ? "正在加载热门弹幕…" : "暂时没有热门弹幕"}</p>}
  </section>;
}
