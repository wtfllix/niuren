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

const minuteHeatmapDateFormatter = new Intl.DateTimeFormat("zh-CN", {
  timeZone: "Asia/Shanghai",
  month: "numeric",
  day: "numeric",
});
const minuteHeatmapPartsFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Shanghai",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

function getShanghaiBucket(value: string) {
  const parts = Object.fromEntries(minuteHeatmapPartsFormatter.formatToParts(new Date(value)).map((part) => [part.type, part.value]));
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    minuteOfDay: Number(parts.hour) * 60 + Number(parts.minute),
  };
}

function heatLevel(messageCount: number, maxMessageCount: number) {
  if (messageCount <= 0 || maxMessageCount <= 0) return 0;
  const ratio = Math.sqrt(messageCount / maxMessageCount);
  if (ratio < 0.25) return 1;
  if (ratio < 0.5) return 2;
  if (ratio < 0.7) return 3;
  if (ratio < 0.88) return 4;
  return 5;
}

function heatColor(level: number, future: boolean) {
  if (future) return "rgba(39,51,74,.025)";
  return ["rgba(39,51,74,.08)", "#d9e7d6", "#b8d5b8", "#f1cf8b", "#eca15e", "#c9544b"][level] ?? "rgba(39,51,74,.08)";
}

function MinuteHeatmap({ data }: { data: DanmuCountsResponse }) {
  const dayMs = 24 * 60 * 60 * 1000;
  const minuteMs = 60 * 1000;
  const fromMs = new Date(data.from).getTime();
  const toMs = new Date(data.to).getTime();
  const dayCount = data.scope === "7d" ? 7 : Math.max(1, Math.ceil((toMs - fromMs) / dayMs));
  const firstDay = getShanghaiBucket(data.from).date;
  const countByMinute = new Map<string, number>();

  for (const item of data.items) {
    const bucketMs = new Date(item.bucketAt).getTime();
    if (!Number.isFinite(bucketMs) || bucketMs < fromMs || bucketMs >= toMs) continue;
    const bucket = getShanghaiBucket(item.bucketAt);
    countByMinute.set(`${bucket.date}:${bucket.minuteOfDay}`, item.messageCount);
  }

  const days = Array.from({ length: Math.min(7, dayCount) }, (_, index) => {
    const startMs = fromMs + index * dayMs;
    const start = new Date(startMs);
    const date = getShanghaiBucket(start.toISOString()).date;
    return { date, startMs, label: minuteHeatmapDateFormatter.format(start) };
  });
  const maxMessageCount = Math.max(1, ...countByMinute.values());

  if (!data.items.length) return <div className="echo-empty">最近 7 天还没有留下声音。</div>;

  return (
    <div className="echo-minute-heatmap">
      <div className="echo-heatmap-hours" aria-hidden="true">
        <span>00:00</span><span>06:00</span><span>12:00</span><span>18:00</span><span>24:00</span>
      </div>
      <div className="echo-heatmap-body">
        <div className="echo-heatmap-days" aria-hidden="true">
          {days.map((day) => <span key={day.date}>{day.label}</span>)}
        </div>
        <svg className="echo-heatmap-svg" viewBox={`0 0 1440 ${days.length}`} role="img" aria-labelledby="echo-heatmap-title echo-heatmap-desc">
          <title id="echo-heatmap-title">最近 7 天每分钟弹幕热力图</title>
          <desc id="echo-heatmap-desc">共收到 {numberFormatter.format(data.summary.messageCount)} 条弹幕，颜色越深表示该分钟弹幕越多。</desc>
          {days.flatMap((day, dayIndex) => Array.from({ length: 1440 }, (_, minute) => {
            const bucketMs = day.startMs + minute * minuteMs;
            const future = bucketMs >= toMs;
            const count = future ? 0 : countByMinute.get(`${day.date}:${minute}`) ?? 0;
            const level = heatLevel(count, maxMessageCount);
            return (
              <rect key={`${day.date}-${minute}`} x={minute} y={dayIndex + 0.08} width="1" height="0.84" fill={heatColor(level, future)}>
                <title>{`${day.label} ${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")} · ${future ? "尚未到达" : `${numberFormatter.format(count)} 条弹幕`}`}</title>
              </rect>
            );
          }))}
        </svg>
      </div>
      <div className="echo-heatmap-legend" aria-hidden="true">
        <span>少</span><i className="is-0" /><i className="is-1" /><i className="is-2" /><i className="is-3" /><i className="is-4" /><i className="is-5" /><span>多</span>
      </div>
      <p className="echo-heatmap-range">{firstDay} 起 · 每个色块代表 1 分钟 · 悬停查看具体弹幕数</p>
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
    fetchJson<DanmuCountsResponse>("/api/v1/danmu/message-counts?scope=7d", signal),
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
    }, 60_000);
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
        <header className="echo-section-heading"><div><p>LATEST LIVE</p><h2 id="echo-journey-title">最近 7 天每分钟有多热闹？</h2></div><span>按 1 分钟统计</span></header>
        {counts ? <MinuteHeatmap data={counts} /> : <div className="echo-empty">正在翻找最近 7 天的热闹……</div>}
        {peak ? <p className="echo-peak-story">最热闹的是 <b>{formatTime(peak.bucketAt)}</b>，这一分钟冒出了 <b>{numberFormatter.format(peak.messageCount)}</b> 条弹幕。</p> : null}
      </section>

      <details className="echo-data-note"><summary>这些声音和数字是怎么来的？</summary><p>这里展示最近 7 天、按 1 分钟聚合的弹幕热度轨迹。{topLabels.description} 记录虎牙直播间真实普通文本发言次数，不代表点赞、认可度或本站社区热度。历史弹幕与烂梗会放在另一个独立模块。</p><p>页面生成于 {formatTime(counts?.generatedAt ?? live.generatedAt)}，采集状态：{live.room.collectorStatus === "listening" ? "监听中" : live.room.collectorStatus === "idle" ? "待机" : "连接波动"}。</p></details>
    </div>
  );
}
