"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, Copy } from "lucide-react";
import type {
  DanmuApiErrorResponse,
  DanmuCountsResponse,
  DanmuLiveResponse,
  DanmuRealtimeTopMessagesResponse,
  DanmuTopMessagesResponse,
} from "@/lib/danmu/types";

const numberFormatter = new Intl.NumberFormat("zh-CN");
const timeFormatter = new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });
const clockFormatter = new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai", hour: "2-digit", minute: "2-digit", hour12: false });

async function fetchJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(url, { cache: "no-store", signal });
  const value = await response.json() as T | DanmuApiErrorResponse;
  if (!response.ok) {
    const message = typeof value === "object" && value !== null && "error" in value
      ? (value as DanmuApiErrorResponse).error.message
      : "数据请求失败";
    throw new Error(message);
  }
  return value as T;
}

function formatTime(value: string | null, clockOnly = false) {
  if (!value) return "暂缺";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "暂缺";
  return (clockOnly ? clockFormatter : timeFormatter).format(date);
}

export function danmuTopLabels(scope: DanmuTopMessagesResponse["scope"] | null) {
  const isDaily = scope === "day";
  return {
    eyebrow: isDaily ? "TODAY'S TOP 50" : "SESSION TOP 50",
    title: isDaily ? "今日弹幕 Top 50" : "本场弹幕 Top 50",
    incomplete: isDaily ? "今日采集存在缺口" : "本场采集存在缺口",
    empty: isDaily ? "今天还没有可排行的弹幕。" : "这场直播还没有可排行的弹幕。",
    description: isDaily
      ? "当前没有可用直播场次，弹幕 Top 50 已降级为今日统计。"
      : "弹幕 Top 50 按整场直播统计，不会因为跨零点被拆成两天。",
  };
}

function VolumeStory({ data }: { data: DanmuCountsResponse }) {
  const width = 760;
  const height = 220;
  const paddingX = 18;
  const paddingY = 24;
  const max = Math.max(1, ...data.items.map((item) => item.messageCount));
  const points = data.items.map((item, index) => ({
    ...item,
    x: data.items.length === 1 ? width / 2 : paddingX + index * (width - paddingX * 2) / (data.items.length - 1),
    y: height - paddingY - item.messageCount / max * (height - paddingY * 2),
  }));
  const path = points.map((point, index) => `${index ? "L" : "M"}${point.x.toFixed(1)},${point.y.toFixed(1)}`).join(" ");
  const peak = points.reduce<(typeof points)[number] | null>((best, point) => !best || point.messageCount > best.messageCount ? point : best, null);

  if (!points.length) return <div className="echo-empty">这里还没有留下声音。</div>;

  return (
    <div className="echo-volume-story">
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-labelledby="echo-chart-title echo-chart-desc">
        <title id="echo-chart-title">这段时间的直播间热闹轨迹</title>
        <desc id="echo-chart-desc">共收到 {numberFormatter.format(data.summary.messageCount)} 条弹幕，峰值时间桶有 {numberFormatter.format(peak?.messageCount ?? 0)} 条。</desc>
        <defs><linearGradient id="echo-area-gradient" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#ec655d" stopOpacity=".3" /><stop offset="1" stopColor="#f4ad43" stopOpacity=".03" /></linearGradient></defs>
        <path className="echo-chart-baseline" d={`M${paddingX},${height - paddingY} H${width - paddingX}`} />
        <path className="echo-chart-area" d={`${path} L${points.at(-1)?.x},${height - paddingY} L${points[0]?.x},${height - paddingY} Z`} />
        <path className="echo-chart-line" d={path} />
        {peak && peak.messageCount > 0 ? <g className="echo-chart-peak"><circle cx={peak.x} cy={peak.y} r="7" /><text x={peak.x} y={Math.max(14, peak.y - 16)} textAnchor="middle">{formatTime(peak.bucketAt, true)} · {numberFormatter.format(peak.messageCount)} 条</text></g> : null}
      </svg>
      <div className="echo-chart-time" aria-hidden="true"><span>{formatTime(data.from)}</span><span>{formatTime(data.to)}</span></div>
    </div>
  );
}

export function DanmuDashboard() {
  const [live, setLive] = useState<DanmuLiveResponse | null>(null);
  const [counts, setCounts] = useState<DanmuCountsResponse | null>(null);
  const [topMessages, setTopMessages] = useState<DanmuTopMessagesResponse | null>(null);
  const [realtimeTopMessages, setRealtimeTopMessages] = useState<DanmuRealtimeTopMessagesResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshWarning, setRefreshWarning] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const fetchLive = useCallback(async (signal?: AbortSignal) => (
    fetchJson<DanmuLiveResponse>("/api/v1/danmu/live", signal)
  ), []);

  const fetchStableStats = useCallback(async (signal?: AbortSignal) => Promise.all([
    fetchJson<DanmuCountsResponse>("/api/v1/danmu/message-counts?scope=session", signal),
    fetchJson<DanmuTopMessagesResponse>("/api/v1/danmu/top-messages", signal),
  ]), []);

  const fetchRealtimeTopMessages = useCallback(async (signal?: AbortSignal) => (
    fetchJson<DanmuRealtimeTopMessagesResponse>("/api/v1/danmu/realtime-top-messages", signal)
  ), []);

  useEffect(() => {
    const controller = new AbortController();
    void fetchLive(controller.signal)
      .then((nextLive) => {
        setLive(nextLive);
        return Promise.all([
          fetchStableStats(controller.signal),
          fetchRealtimeTopMessages(controller.signal),
        ]);
      })
      .then(([[nextCounts, nextTopMessages], nextRealtimeTopMessages]) => { setCounts(nextCounts); setTopMessages(nextTopMessages); setRealtimeTopMessages(nextRealtimeTopMessages); })
      .catch((caught: unknown) => {
        if (caught instanceof DOMException && caught.name === "AbortError") return;
        setError(caught instanceof Error ? caught.message : "弹幕数据暂时不可用");
      })
      .finally(() => setLoading(false));
    return () => controller.abort();
  // Initial data load intentionally runs once.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!live) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState !== "visible") return;
      void fetchLive()
        .then((nextLive) => { setLive(nextLive); setRefreshWarning(null); })
        .catch(() => setRefreshWarning("直播状态暂时更新失败，正在保留上一份数据"));
    }, 15_000);
    return () => window.clearInterval(timer);
  }, [live, fetchLive]);

  useEffect(() => {
    if (!live) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState !== "visible") return;
      void fetchStableStats()
        .then(([nextCounts, nextTopMessages]) => { setCounts(nextCounts); setTopMessages(nextTopMessages); })
        .catch(() => setRefreshWarning("最新直播统计更新慢了一拍，正在保留上一份数据"));
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [live, fetchStableStats]);

  useEffect(() => {
    if (!live) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState !== "visible") return;
      void fetchRealtimeTopMessages()
        .then((nextRealtimeTopMessages) => { setRealtimeTopMessages(nextRealtimeTopMessages); setRefreshWarning(null); })
        .catch(() => setRefreshWarning("实时 Top 榜更新慢了一拍，正在保留上一份数据"));
    }, 10_000);
    return () => window.clearInterval(timer);
  }, [live, fetchRealtimeTopMessages]);

  const peak = counts?.summary.peak ?? null;
  const topLabels = danmuTopLabels(topMessages?.scope ?? null);

  const topRangeLabel = topMessages?.session
    ? `${formatTime(topMessages.session.startedAt)}${topMessages.session.endedAt ? ` – ${formatTime(topMessages.session.endedAt)}` : " 至今"}`
    : topMessages?.date ?? "今天";

  const copyMessage = useCallback(async (key: string, content: string) => {
    try {
      await navigator.clipboard.writeText(content);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((current) => current === key ? null : current), 1600);
    } catch {
      setCopiedKey(null);
    }
  }, []);

  if (loading && !live) return <div className="echo-state-card" aria-live="polite"><span aria-hidden="true">📡</span>正在听直播间的声音……</div>;
  if (error || !live) return <div className="echo-state-card is-error" role="status"><span aria-hidden="true">📻</span><strong>今天暂时没收到直播间的声音</strong><p>{error ?? "监听器暂时不可用"}</p><button type="button" onClick={() => window.location.reload()}>再听一次</button></div>;

  return (
    <div className="echo-dashboard">
      {live.testMode ? <p className="echo-test-stamp">替身直播间 · 功能测试中</p> : null}

      {refreshWarning ? <p className="echo-refresh-warning">{refreshWarning}</p> : null}

      <section className="echo-section echo-realtime-ranking" aria-labelledby="echo-realtime-ranking-title">
        <header className="echo-section-heading"><div><p>WHAT&apos;S TRENDING</p><h2 id="echo-realtime-ranking-title">刚刚大家在刷什么？</h2></div><span>已隐藏纯符号与纯笑声 · 每 10 秒更新</span></header>
        <div className="echo-window-grid">{(["1m", "5m", "10m"] as const).map((windowName) => {
          const windowData = realtimeTopMessages?.windows.find((item) => item.window === windowName);
          const label = windowName === "1m" ? "最近 1 分钟" : windowName === "5m" ? "最近 5 分钟" : "最近 10 分钟";
          const shortLabel = windowName === "1m" ? "1 分钟" : windowName === "5m" ? "5 分钟" : "10 分钟";
          return <article className={`echo-window-card is-${windowName}`} key={windowName}>
            <header><b>{shortLabel}</b><span>{numberFormatter.format(windowData?.totalMessages ?? 0)} 条弹幕</span></header>
            {windowData?.items.length ? <ol>{windowData.items.map((item) => {
              const copyKey = `${windowName}:${item.rank}`;
              const copied = copiedKey === copyKey;
              return <li key={`${item.rank}-${item.content}`}><b>{item.rank}</b><span title={item.content}>{item.content}</span><strong>{numberFormatter.format(item.messageCount)}</strong><button type="button" className={copied ? "is-copied" : ""} onClick={() => void copyMessage(copyKey, item.content)} aria-label={copied ? `已复制${label}第 ${item.rank} 名弹幕` : `复制${label}第 ${item.rank} 名弹幕：${item.content}`} title={copied ? "已复制" : "复制弹幕"}>{copied ? <Check size={14} /> : <Copy size={14} />}</button></li>;
            })}</ol> : <p className="echo-window-empty">这段时间还没有弹幕</p>}
          </article>;
        })}</div>
      </section>

      <section className="echo-section echo-ranking" aria-labelledby="echo-ranking-title">
        <header className="echo-section-heading">
          <div><p>{topLabels.eyebrow}</p><h2 id="echo-ranking-title">{topLabels.title}</h2></div>
          <span>{topRangeLabel} · 已过滤低信息弹幕{topMessages?.dataComplete === false ? ` · ${topLabels.incomplete}` : ""}</span>
        </header>
        {topMessages?.items.length ? <ol className="echo-ranking-list">{topMessages.items.slice(0, 50).map((item) => (
          <li className={item.rank <= 3 ? `is-top-${item.rank}` : ""} key={`${item.rank}-${item.content}`}>
            <b>{String(item.rank).padStart(2, "0")}</b>
            <div><span title={item.content}>{item.content || "（空文本）"}</span><strong>{numberFormatter.format(item.messageCount)} 次出现</strong></div>
            <button type="button" onClick={() => void copyMessage(`top:${item.rank}`, item.content)} aria-label={`复制第 ${item.rank} 名弹幕：${item.content}`}>
              {copiedKey === `top:${item.rank}` ? "已复制 ✓" : "复制"}
            </button>
          </li>
        ))}</ol> : <div className="echo-empty">{topLabels.empty}</div>}
      </section>

      <section className="echo-section echo-journey" aria-labelledby="echo-journey-title">
        <header className="echo-section-heading"><div><p>LATEST LIVE</p><h2 id="echo-journey-title">最新一场直播有多热闹？</h2></div><span>按 5 分钟统计</span></header>
        {counts ? <VolumeStory data={counts} /> : <div className="echo-empty">正在翻找这段时间的热闹……</div>}
        {peak ? <p className="echo-peak-story">最热闹的是 <b>{formatTime(peak.bucketAt)}</b>，一个时间桶里冒出了 <b>{numberFormatter.format(peak.messageCount)}</b> 条弹幕。</p> : null}
      </section>

      <details className="echo-data-note"><summary>这些声音和数字是怎么来的？</summary><p>这里展示最新一场直播的实时弹幕与热度轨迹。{topLabels.description} 记录虎牙直播间真实普通文本发言次数，不代表点赞、认可度或本站社区热度。历史弹幕与烂梗会放在另一个独立模块。</p><p>页面生成于 {formatTime(counts?.generatedAt ?? live.generatedAt)}，采集状态：{live.room.collectorStatus === "listening" ? "监听中" : live.room.collectorStatus === "idle" ? "待机" : "连接波动"}。</p></details>
    </div>
  );
}
