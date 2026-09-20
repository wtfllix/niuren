"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";
import {
  createDanmuRadarDays,
  downsampleForDisplay,
  getMinuteAtPointerPosition,
  getNiceYAxisMax,
  getYAxisTicks,
  scaleDanmuCountToY,
  type DanmuActiveSegment,
  type DanmuMinuteCount,
  type DanmuRadarDay,
} from "@/lib/danmu/radar";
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

const RADAR_WIDTH = 760;
const RADAR_HEIGHT = 220;
const RADAR_LEFT = 60;
const RADAR_RIGHT = 14;
const RADAR_TOP = 28;
const RADAR_BOTTOM = 188;
const RADAR_PLOT_WIDTH = RADAR_WIDTH - RADAR_LEFT - RADAR_RIGHT;
const RADAR_PLOT_HEIGHT = RADAR_BOTTOM - RADAR_TOP;

function formatRadarMinute(minute: number) {
  return `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
}

function DanmuRadarSegmentView({ segment, minutes }: {
  segment: DanmuActiveSegment;
  minutes: DanmuMinuteCount[];
}) {
  const plotRef = useRef<HTMLDivElement>(null);
  const [plotWidth, setPlotWidth] = useState(720);
  const [hoverMinute, setHoverMinute] = useState<number | null>(null);
  useEffect(() => {
    const plot = plotRef.current;
    if (!plot) return;
    const observer = new ResizeObserver(([entry]) => setPlotWidth(Math.round(entry.contentRect.width)));
    observer.observe(plot);
    return () => observer.disconnect();
  }, []);

  const segmentPeak = useMemo(() => Math.max(0, ...minutes.map((minute) => minute.messageCount)), [minutes]);
  const yMax = getNiceYAxisMax(segmentPeak);
  const yTicks = useMemo(() => getYAxisTicks(yMax), [yMax]);
  const displayPoints = useMemo(() => downsampleForDisplay(minutes, Math.max(40, Math.floor(plotWidth * 0.5))), [minutes, plotWidth]);
  const segmentLength = segment.endMinute - segment.startMinute + 1;
  const xForMinute = (minute: number) => RADAR_LEFT + (minute - segment.startMinute) / segmentLength * RADAR_PLOT_WIDTH;
  const linePath = useMemo(() => displayPoints.map((minute, index) => {
    const x = RADAR_LEFT + (minute.minuteOfDay - segment.startMinute) / segmentLength * RADAR_PLOT_WIDTH;
    const y = scaleDanmuCountToY(minute.messageCount, yMax, RADAR_TOP, RADAR_BOTTOM);
    return `${index ? "L" : "M"}${x.toFixed(2)},${y.toFixed(2)}`;
  }).join(" "), [displayPoints, yMax, segment.startMinute, segmentLength]);
  const selected = hoverMinute === null ? null : minutes[hoverMinute - segment.startMinute] ?? null;

  function inspectMinute(clientX: number, left: number, width: number) {
    const minute = getMinuteAtPointerPosition(minutes, clientX, left, width);
    if (minute) setHoverMinute(minute.minuteOfDay);
  }

  return <article className="echo-radar-segment">
    <div className="echo-radar-segment-heading"><strong>{formatRadarMinute(segment.startMinute)} – {formatRadarMinute(segment.endMinute)}</strong><span>弹幕活跃时段 · {numberFormatter.format(segment.totalCount)} 条</span></div>
    <div className="echo-radar-plot" ref={plotRef}>
      <svg className="echo-radar-svg" viewBox={`0 0 ${RADAR_WIDTH} ${RADAR_HEIGHT}`} preserveAspectRatio="none" role="img" aria-label={`${formatRadarMinute(segment.startMinute)} 到 ${formatRadarMinute(segment.endMinute)}的弹幕折线图`}>
        <text className="echo-radar-unit" x={4} y={16}>弹幕 / 分钟</text>
        {yTicks.map((tick) => {
          const y = scaleDanmuCountToY(tick, yMax, RADAR_TOP, RADAR_BOTTOM);
          return <g key={tick}><line className={`echo-radar-grid${tick === 0 ? " is-zero" : ""}`} x1={RADAR_LEFT} x2={RADAR_WIDTH - RADAR_RIGHT} y1={y} y2={y} /><text className="echo-radar-y-tick" x={RADAR_LEFT - 9} y={y + 3} textAnchor="end">{numberFormatter.format(tick)}</text></g>;
        })}
        {linePath ? <path className="echo-radar-line" d={linePath} /> : null}
        {selected ? <g className="echo-radar-focus"><line x1={xForMinute(selected.minuteOfDay)} x2={xForMinute(selected.minuteOfDay)} y1={RADAR_TOP} y2={RADAR_BOTTOM} /><circle cx={xForMinute(selected.minuteOfDay)} cy={scaleDanmuCountToY(selected.messageCount, yMax, RADAR_TOP, RADAR_BOTTOM)} r="5" /></g> : null}
        <text className="echo-radar-hour" x={RADAR_LEFT} y={211} textAnchor="start">{formatRadarMinute(segment.startMinute)}</text>
        <text className="echo-radar-hour" x={RADAR_WIDTH - RADAR_RIGHT} y={211} textAnchor="end">{formatRadarMinute(segment.endMinute)}</text>
        <rect className="echo-radar-hit-area" x={RADAR_LEFT} y={RADAR_TOP} width={RADAR_PLOT_WIDTH} height={RADAR_PLOT_HEIGHT}
          onPointerDown={(event) => { const bounds = event.currentTarget.getBoundingClientRect(); inspectMinute(event.clientX, bounds.left, bounds.width); }}
          onPointerMove={(event) => { const bounds = event.currentTarget.getBoundingClientRect(); inspectMinute(event.clientX, bounds.left, bounds.width); }}
          onPointerLeave={(event) => { if (event.pointerType === "mouse") setHoverMinute(null); }} />
      </svg>
      <p className="echo-radar-readout" aria-live="polite">{selected ? `${formatRadarMinute(selected.minuteOfDay)} · ${numberFormatter.format(selected.messageCount)} 条弹幕` : "移动或点按折线，查看具体分钟"}</p>
    </div>
  </article>;
}

function DanmuRadarDayView({ day, label }: { day: DanmuRadarDay; label: string }) {
  return <section className="echo-radar-day" aria-label={`${label}弹幕雷达`}>
    <div className="echo-radar-day-heading"><h3>{label} <span>· {day.dateKey.slice(5).replace("-", "/")}</span></h3>{day.segments.length ? <span>{day.segments.length} 段弹幕活跃时段</span> : null}</div>
    {day.segments.length ? <div className="echo-radar-segments">{day.segments.map((segment) => <DanmuRadarSegmentView
      key={`${segment.startMinute}-${segment.endMinute}`}
      segment={segment}
      minutes={day.minutes.slice(segment.startMinute, segment.endMinute + 1)}
    />)}</div> : <p className="echo-radar-no-data">暂无已采集弹幕数据</p>}
  </section>;
}

function DanmuRadar({ data }: { data: DanmuCountsResponse }) {
  const days = useMemo(() => createDanmuRadarDays(data), [data]);
  return <div className="echo-radar-days">{days.map((day, index) => <DanmuRadarDayView key={day.dateKey} day={day} label={["今天", "昨天", "前天"][index] ?? day.dateKey} />)}</div>;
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
    fetchJson<DanmuCountsResponse>("/api/v1/danmu/message-counts?scope=3d", signal),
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
        <header className="echo-section-heading"><div><p>CLIP RADAR</p><h2 id="echo-journey-title">弹幕雷达</h2><p className="echo-radar-intro">通过弹幕活跃度，快速定位可能值得剪辑的直播片段。</p></div><span>最近 3 天 · 每分钟更新</span></header>
        {counts ? <DanmuRadar data={counts} /> : <div className="echo-empty">正在寻找值得回看的片段……</div>}
        <p className="echo-radar-source-note">统计基于当前已采集弹幕数据。</p>
      </section>

      <details className="echo-data-note"><summary>这些声音和数字是怎么来的？</summary><p>弹幕雷达展示今天、昨天和前天已采集到的逐分钟弹幕数，并将长时间没有已采集弹幕的部分收起。统计基于当前已采集弹幕数据。{topLabels.description} 数字不代表点赞或认可度。</p><p>页面生成于 {formatTime(counts?.generatedAt ?? live.generatedAt)}，采集状态：{live.room.collectorStatus === "listening" ? "监听中" : live.room.collectorStatus === "idle" ? "待机" : "连接波动"}。</p></details>
    </div>
  );
}
