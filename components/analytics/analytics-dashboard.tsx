"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, ChevronRight, RefreshCw, X } from "lucide-react";
import type {
  AnalyticsCard,
  AnalyticsKpi,
  AnalyticsLivePayload,
  AnalyticsPayload,
  AnalyticsSeries,
  AnalyticsStatus,
} from "@/lib/analytics/types";

type RangeKey = "today" | "7d" | "30d";

const RANGES: Array<{ key: RangeKey; label: string }> = [
  { key: "today", label: "今日" },
  { key: "7d", label: "最近 7 天" },
  { key: "30d", label: "最近 30 天" },
];

const STATUS_LABEL: Record<AnalyticsStatus, string> = {
  ok: "已接入",
  partial: "部分",
  unsupported: "暂不支持",
};

const numberFormat = new Intl.NumberFormat("zh-CN");

function formatNumber(value: number | string | null | undefined) {
  if (typeof value === "string") return value;
  if (value === null || value === undefined) return "—";
  return numberFormat.format(value);
}

function formatDuration(seconds: number) {
  if (!Number.isFinite(seconds) || seconds <= 0) return "0 秒";
  if (seconds < 60) return `${Math.round(seconds)} 秒`;
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const rest = Math.round(seconds % 60);
  return [hours ? `${hours} 小时` : "", minutes ? `${minutes} 分` : "", !hours && rest ? `${rest} 秒` : ""].filter(Boolean).join(" ");
}

function valueText(value: number | string | null, unit: string) {
  if (value === null) return "未知";
  if (typeof value === "string") return value;
  if (unit === "秒") return formatDuration(value);
  return `${formatNumber(value)}${unit ? ` ${unit}` : ""}`;
}

function shortDate(date: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(date) ? date.slice(5) : date;
}

function formatClock(iso: string | null) {
  if (!iso) return "—";
  const time = new Date(iso);
  if (Number.isNaN(time.getTime())) return "—";
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).format(time);
}

function Sparkline({ points }: { points: AnalyticsSeries["points"] }) {
  if (points.length < 2) return null;
  const values = points.map((point) => point.value);
  const max = Math.max(...values, 1);
  const min = Math.min(...values, 0);
  const span = Math.max(1, max - min);
  const coords = points.map((point, index) => {
    const x = (index / (points.length - 1)) * 100;
    const y = 30 - ((point.value - min) / span) * 26;
    return `${x.toFixed(2)},${y.toFixed(2)}`;
  });
  return (
    <svg className="analytics-sparkline" viewBox="0 0 100 32" preserveAspectRatio="none" aria-hidden="true">
      <polyline points={coords.join(" ")} fill="none" stroke="currentColor" strokeWidth="1.6" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

function TrendBars({ series }: { series: AnalyticsSeries }) {
  const max = Math.max(...series.points.map((point) => point.value), 1);
  const hasValues = series.points.some((point) => point.value > 0);
  return (
    <section className="analytics-trend">
      <header>
        <h4>{series.label}</h4>
        <span>{series.points.reduce((sum, point) => sum + point.value, 0)} {series.unit}</span>
      </header>
      {series.points.length === 0 || !hasValues ? (
        <p className="analytics-empty">当前区间暂无记录</p>
      ) : (
        <>
          <div className="analytics-bars" role="img" aria-label={`${series.label}趋势`}>
            {series.points.map((point) => (
              <div className="analytics-bar-cell" key={point.date} title={`${point.date}：${point.value} ${series.unit}`}>
                <span style={{ height: `${Math.max(3, (point.value / max) * 100)}%` }} />
              </div>
            ))}
          </div>
          <div className="analytics-bar-axis" aria-hidden="true">
            <span>{shortDate(series.points[0].date)}</span>
            <span>{shortDate(series.points[series.points.length - 1].date)}</span>
          </div>
        </>
      )}
    </section>
  );
}

function KpiCard({ kpi }: { kpi: AnalyticsKpi }) {
  const unknown = kpi.value === null;
  return (
    <article className="analytics-kpi" data-status={kpi.status}>
      <header>
        <span>{kpi.label}</span>
        <em>{STATUS_LABEL[kpi.status]}</em>
      </header>
      <strong>{unknown ? (kpi.status === "partial" ? "未知" : "暂不支持") : `${formatNumber(kpi.value)}${kpi.unit ? ` ${kpi.unit}` : ""}`}</strong>
      <p>{kpi.note}</p>
    </article>
  );
}

function CardBody({ card }: { card: AnalyticsCard }) {
  const primaryValue = card.status === "unsupported" && (!card.primary || card.primary.value === null)
    ? "暂不支持"
    : card.primary ? valueText(card.primary.value, card.primary.unit) : "暂不支持";
  const spark = card.series.find((series) => series.points.some((point) => point.value > 0));
  return (
    <>
      <header className="analytics-card-head">
        <span>{card.eyebrow}</span>
        <em data-status={card.status}>{STATUS_LABEL[card.status]}</em>
      </header>
      <h3>{card.title}</h3>
      <div className="analytics-card-primary">
        <strong>{primaryValue}</strong>
        <small>{card.primary?.label ?? "暂不支持"}</small>
      </div>
      <ul className="analytics-card-secondary">
        {card.secondary.slice(0, 3).map((item) => (
          <li key={item.label}>
            <span>{item.label}</span>
            <b>{valueText(item.value, item.unit ?? "")}</b>
          </li>
        ))}
      </ul>
      {spark ? <Sparkline points={spark.points} /> : null}
      <footer className="analytics-card-foot">
        <span>{card.note}</span>
        <ChevronRight size={15} aria-hidden="true" />
      </footer>
    </>
  );
}

function DetailDialog({ card, onClose }: { card: AnalyticsCard; onClose: () => void }) {
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = previous;
      trigger?.focus();
    };
  }, [onClose]);

  return (
    <div className="analytics-overlay" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div className="analytics-dialog" role="dialog" aria-modal="true" aria-labelledby="analytics-dialog-title">
        <header className="analytics-dialog-head">
          <div>
            <span>{card.eyebrow}</span>
            <h2 id="analytics-dialog-title">{card.title}</h2>
            <p>{card.note}</p>
          </div>
          <div className="analytics-dialog-actions">
            <em data-status={card.status}>{STATUS_LABEL[card.status]}</em>
            <button ref={closeRef} type="button" className="analytics-icon-button" onClick={onClose} aria-label="关闭详情">
              <X size={18} />
            </button>
          </div>
        </header>

        <div className="analytics-dialog-primary">
          <strong>{card.status === "unsupported" && (!card.primary || card.primary.value === null)
            ? "暂不支持"
            : card.primary ? valueText(card.primary.value, card.primary.unit) : "暂不支持"}</strong>
          <span>{card.primary?.label ?? "暂无可用指标"}</span>
        </div>

        {card.secondary.length ? (
          <div className="analytics-dialog-secondary">
            {card.secondary.map((item) => (
              <div key={item.label}>
                <span>{item.label}</span>
                <b>{valueText(item.value, item.unit ?? "")}</b>
              </div>
            ))}
          </div>
        ) : null}

        {card.details.length ? (
          <section className="analytics-detail-list">
            <h3>明细与口径</h3>
            <dl>
              {card.details.map((item, index) => (
                <div key={`${item.label}-${index}`}>
                  <dt>{item.label}</dt>
                  <dd>
                    <b>{formatNumber(item.value)}{item.unit && typeof item.value === "number" ? ` ${item.unit}` : ""}</b>
                    {item.note ? <small>{item.note}</small> : null}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ) : null}

        <section className="analytics-detail-trends">
          <h3>历史趋势（{card.series.length ? "当前区间" : "无"}）</h3>
          {card.series.length ? card.series.map((series) => <TrendBars key={series.key} series={series} />) : (
            <p className="analytics-empty">该模块暂无可信的历史序列。</p>
          )}
        </section>
      </div>
    </div>
  );
}

function withLiveCard(card: AnalyticsCard, live: AnalyticsLivePayload): AnalyticsCard {
  if (card.key !== "companion") return card;
  const { current, authority } = live;
  const status: AnalyticsStatus = authority.status === "unknown" ? "partial" : "ok";
  return {
    ...card,
    status,
    primary: {
      ...card.primary!,
      label: authority.status === "unknown" ? "积分资格（未知）" : "当前积分资格",
      value: current.eligibleUsers,
    },
    secondary: [
      { label: "会话在线", value: current.activeUsers, unit: "人" },
      { label: "有效 Session", value: current.activeSessions, unit: "个" },
      { label: "当前场次", value: current.liveSessionUsers ?? "未知", unit: current.liveSessionUsers === null ? undefined : "人" },
      { label: "最近 2 分钟入账", value: current.issuedUsers, unit: "人" },
    ],
    details: [
      ...card.details.filter((detail) => !detail.label.startsWith("主题 · ")).map((detail) => {
        if (detail.label === "暂停（offline）") return { ...detail, value: current.pausedUsers };
        if (detail.label === "未满足（unknown）") return { ...detail, value: current.unknownUsers };
        if (detail.label === "最近 2 分钟入账积分") return { ...detail, value: current.issuedPoints };
        if (detail.label === "权威直播状态") {
          return { ...detail, value: authority.status === "live" ? "直播中" : authority.status === "offline" ? "已下播" : "未知" };
        }
        return detail;
      }),
      ...current.themes.map((theme) => ({ label: `主题 · ${theme.name}`, value: theme.users, unit: "人" })),
    ],
  };
}

export function AnalyticsDashboard() {
  const [range, setRange] = useState<RangeKey>("today");
  const [data, setData] = useState<AnalyticsPayload | null>(null);
  const [live, setLive] = useState<AnalyticsLivePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [expanded, setExpanded] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<string | null>(null);
  const [liveFailed, setLiveFailed] = useState(false);
  const fullAbort = useRef<AbortController | null>(null);
  const liveAbort = useRef<AbortController | null>(null);

  const loadFull = useCallback(async (fresh = false) => {
    fullAbort.current?.abort();
    const controller = new AbortController();
    fullAbort.current = controller;
    try {
      const response = await fetch(`/api/manage/analytics?range=${range}${fresh ? "&fresh=1" : ""}`, { cache: "no-store", signal: controller.signal });
      const body = await response.json().catch(() => ({})) as AnalyticsPayload & { error?: string };
      if (!response.ok) throw new Error(body.error || "运营统计读取失败。");
      if (controller.signal.aborted) return;
      setData(body);
      setLastUpdated(body.generatedAt);
      setError("");
    } catch (caught) {
      if (controller.signal.aborted) return;
      setError(caught instanceof Error ? caught.message : "运营统计读取失败。");
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [range]);

  const loadLive = useCallback(async () => {
    liveAbort.current?.abort();
    const controller = new AbortController();
    liveAbort.current = controller;
    try {
      const response = await fetch(`/api/manage/analytics?scope=live&range=${range}`, { cache: "no-store", signal: controller.signal });
      const body = await response.json().catch(() => ({})) as AnalyticsLivePayload & { error?: string };
      if (!response.ok) throw new Error(body.error || "实时统计读取失败。");
      if (!controller.signal.aborted) {
        setLive(body);
        setLiveFailed(false);
      }
    } catch {
      // The full snapshot remains usable; surface a quiet warning instead of stale-looking live data.
      if (!controller.signal.aborted) setLiveFailed(true);
    }
  }, [range]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadFull();
      void loadLive();
    }, 0);
    return () => {
      window.clearTimeout(timer);
      fullAbort.current?.abort();
      liveAbort.current?.abort();
    };
  }, [loadFull, loadLive]);

  useEffect(() => {
    let fullTimer: ReturnType<typeof setInterval> | undefined;
    let liveTimer: ReturnType<typeof setInterval> | undefined;
    const stop = () => {
      if (fullTimer) clearInterval(fullTimer);
      if (liveTimer) clearInterval(liveTimer);
      fullTimer = undefined;
      liveTimer = undefined;
    };
    const start = () => {
      stop();
      if (document.visibilityState !== "visible") return;
      fullTimer = setInterval(() => { void loadFull(); }, 60_000);
      liveTimer = setInterval(() => { void loadLive(); }, 30_000);
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        void loadFull(true);
        void loadLive();
        start();
      } else stop();
    };
    start();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      stop();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [loadFull, loadLive]);

  const kpis = useMemo(() => {
    if (!data) return [];
    if (!live) return data.kpis;
    return data.kpis.map((kpi) => kpi.key === "companion-eligible"
      ? { ...kpi, value: live.eligibleKpi, status: live.authority.status === "unknown" ? "partial" as const : "ok" as const }
      : kpi);
  }, [data, live]);

  const groups = useMemo(() => data?.groups.map((group) => ({
    ...group,
    cards: group.cards.map((card) => live ? withLiveCard(card, live) : card),
  })) ?? [], [data, live]);

  const selected = useMemo(() => {
    if (!expanded) return null;
    return groups.flatMap((group) => group.cards).find((card) => card.key === expanded) ?? null;
  }, [expanded, groups]);

  const warnings = useMemo(() => {
    const values = new Set<string>([...(data?.warnings ?? []), ...(live?.warnings ?? [])]);
    if (liveFailed) values.add("直播伴侣实时状态暂时无法刷新，当前显示最近一次完整快照。");
    return [...values];
  }, [data, live, liveFailed]);

  const refresh = () => {
    setRefreshing(true);
    void loadFull(true);
    void loadLive();
  };

  const closeDetail = useCallback(() => setExpanded(null), []);

  return (
    <div className="analytics-console">
      <div className="analytics-toolbar">
        <div className="analytics-range-tabs" role="group" aria-label="统计范围">
          {RANGES.map((item) => (
            <button
              key={item.key}
              type="button"
              aria-pressed={range === item.key}
              className={range === item.key ? "is-active" : ""}
              onClick={() => {
                if (range === item.key) return;
                setRefreshing(true);
                setRange(item.key);
              }}
            >
              {item.label}
            </button>
          ))}
        </div>
        <div className="analytics-toolbar-meta">
          <span className="analytics-freshness">
            {lastUpdated ? `更新于 ${formatClock(lastUpdated)}` : "正在读取"}
            <i>{data ? `${data.range.label} · ${data.range.startDate} 至 ${data.range.endDate} · ` : ""}实时 30s · 普通 60s</i>
          </span>
          <button type="button" className="analytics-refresh" onClick={refresh} disabled={refreshing}>
            <RefreshCw size={15} className={refreshing ? "is-spinning" : ""} aria-hidden="true" />
            {refreshing ? "刷新中" : "刷新"}
          </button>
        </div>
      </div>

      {error ? (
        <div className="analytics-error" role="alert">
          <AlertTriangle size={16} aria-hidden="true" />
          <span>{error}</span>
          <button type="button" onClick={refresh}>重试</button>
        </div>
      ) : null}

      {warnings.length ? (
        <ul className="analytics-warnings">
          {warnings.map((warning) => <li key={warning}>{warning}</li>)}
        </ul>
      ) : null}

      {loading && !data ? (
        <div className="analytics-skeleton" aria-live="polite">
          <div className="analytics-skeleton-kpis">{Array.from({ length: 4 }, (_, index) => <span key={index} />)}</div>
          <p>正在读取运营数据…</p>
        </div>
      ) : null}

      {!data && !loading ? (
        <div className="analytics-empty-state">
          <h2>暂时无法读取运营数据</h2>
          <p>请确认数据库和管理员会话正常，然后点击刷新重试。未接入的数据不会用估算值填充。</p>
          <button type="button" onClick={refresh}>重新读取</button>
        </div>
      ) : null}

      {data ? (
        <>
          <section className="analytics-kpi-grid" aria-label="核心指标">
            {kpis.map((kpi) => <KpiCard key={kpi.key} kpi={kpi} />)}
          </section>

          {groups.map((group) => (
            <section className="analytics-group" key={group.key}>
              <header className="analytics-group-head">
                <div>
                  <h2>{group.title}</h2>
                  <p>{group.description}</p>
                </div>
                <span>{group.cards.length} 个模块</span>
              </header>
              <div className="analytics-card-grid">
                {group.cards.map((card) => (
                  <div
                    key={card.key}
                    className="analytics-card"
                    data-status={card.status}
                    role="button"
                    tabIndex={0}
                    aria-haspopup="dialog"
                    onClick={() => setExpanded(card.key)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        setExpanded(card.key);
                      }
                    }}
                  >
                    <CardBody card={card} />
                  </div>
                ))}
              </div>
            </section>
          ))}

          <footer className="analytics-footnote">
            <p>所有数字来自 PostgreSQL 聚合或既有统计接口；同一用户在不同功能的去重键不同，不能相加成“全站独立用户”。</p>
            <p>“暂不支持”表示目前没有可信数据来源，页面不会用注册数、Nginx 请求数或估算值替代。</p>
          </footer>
        </>
      ) : null}

      {selected ? <DetailDialog card={selected} onClose={closeDetail} /> : null}
    </div>
  );
}
