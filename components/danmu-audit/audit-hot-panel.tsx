"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { AUDIT_API, AUDIT_HOT_LIMIT, type AuditFilters, type AuditHot, type AuditWindow } from "@/lib/danmu/audit-types";
import { AuditRequestError, auditRequest, formatAuditTime } from "./audit-browser";

export type AuditHotStatus = "connecting" | "connected" | "paused" | "limited" | "unavailable";
type PollResult = { data: AuditHot | null; status: Exclude<AuditHotStatus, "paused"> };
const initialResult: PollResult = { data: null, status: "connecting" };
const pollMs = 2000;

function subscribeVisibility(callback: () => void) {
  document.addEventListener("visibilitychange", callback);
  return () => document.removeEventListener("visibilitychange", callback);
}

function retryAfterMs(value: string | null) {
  if (!value) return pollMs;
  const parsed = /^\d+$/.test(value) ? Number(value) * 1000 : new Date(value).getTime() - Date.now();
  return Number.isFinite(parsed) ? Math.max(pollMs, parsed) : pollMs;
}

async function withMonitorLock(signal: AbortSignal, read: () => Promise<void>) {
  if (navigator.locks) {
    await navigator.locks.request("niuren-danmu-audit-hot", { signal }, read);
  } else {
    await read();
  }
}

export function AuditHotPanel({ onUnauthorized, onStatus, onRelated }: {
  onUnauthorized: () => void;
  onStatus: (status: AuditHotStatus) => void;
  onRelated: (filters: AuditFilters) => void;
}) {
  const [windowSize, setWindowSize] = useState<AuditWindow>("10s");
  const [threshold, setThreshold] = useState(5);
  const [thresholdInput, setThresholdInput] = useState("5");
  const [thresholdError, setThresholdError] = useState(false);
  const [paused, setPaused] = useState(false);
  const [result, setResult] = useState(initialResult);
  const visible = useSyncExternalStore(subscribeVisibility, () => !document.hidden, () => true);
  const inFlight = useRef<Promise<void> | null>(null);
  const limitedUntil = useRef(0);
  const status = paused || !visible ? "paused" : result.status;

  useEffect(() => onStatus(status), [onStatus, status]);

  useEffect(() => {
    if (paused || !visible) return;
    const controller = new AbortController();
    const { signal } = controller;
    let timer: ReturnType<typeof setTimeout>;
    let failures = 0;
    let sessionExpired = false;

    function schedule(delay: number) {
      if (!signal.aborted && !sessionExpired) timer = setTimeout(tick, Math.min(delay, 2_147_483_647));
    }

    async function tick() {
      if (inFlight.current) await inFlight.current;
      if (signal.aborted || document.hidden) return;
      const wait = limitedUntil.current - Date.now();
      if (wait > 0) {
        schedule(wait);
        return;
      }
      let delay = pollMs;
      const pending = withMonitorLock(signal, async () => {
        if (signal.aborted || document.hidden) return;
        const started = Date.now();
        try {
          const params = new URLSearchParams({ window: windowSize, threshold: String(threshold), limit: String(AUDIT_HOT_LIMIT) });
          const data = await auditRequest<AuditHot>(`${AUDIT_API}/hot?${params}`, { signal });
          if (signal.aborted) return;
          failures = 0;
          setResult({ data, status: "connected" });
          delay = Math.max(0, pollMs - (Date.now() - started));
        } catch (error) {
          if (signal.aborted) return;
          if (error instanceof AuditRequestError && error.status === 401) {
            sessionExpired = true;
            onUnauthorized();
            return;
          }
          if (error instanceof AuditRequestError && error.status === 429) {
            failures = 0;
            delay = retryAfterMs(error.retryAfter);
            limitedUntil.current = Date.now() + delay;
            setResult((previous) => ({ ...previous, status: "limited" }));
          } else {
            failures += 1;
            delay = Math.min(30_000, pollMs * 2 ** Math.min(failures, 4));
            setResult((previous) => ({ ...previous, status: "unavailable" }));
          }
        }
      }).catch(() => {
        if (signal.aborted) return;
        delay = 4000;
        setResult((previous) => ({ ...previous, status: "unavailable" }));
      });

      inFlight.current = pending;
      await pending;
      if (inFlight.current === pending) inFlight.current = null;
      schedule(delay);
    }

    void tick();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [onUnauthorized, paused, threshold, visible, windowSize]);

  function applyThreshold() {
    if (!/^\d{1,4}$/.test(thresholdInput) || Number(thresholdInput) < 2 || Number(thresholdInput) > 1000) {
      setThresholdError(true);
      return;
    }
    const next = Number(thresholdInput);
    setThresholdError(false);
    setThresholdInput(String(next));
    if (next === threshold) return;
    setResult(initialResult);
    setThreshold(next);
  }

  const data = result.data?.window === windowSize && result.data.threshold === threshold ? result.data : null;
  const stale = Boolean(data && (paused || !visible || result.status !== "connected"));
  const statusText = result.status === "limited" ? "数据源限流，按服务器指定时间重试。"
    : result.status === "unavailable" ? "数据暂不可用，将自动重试。"
    : result.status === "connecting" && !paused ? "正在获取统计…" : "";

  return <aside className="audit-monitor" aria-labelledby="audit-monitor-heading">
    <section className="audit-panel audit-monitor-config">
      <div className="audit-panel-header">
        <h2 id="audit-monitor-heading">当前高频监控</h2>
        <button type="button" onClick={() => setPaused(!paused)}>{paused ? "恢复监控" : "暂停监控"}</button>
      </div>
      <div className="audit-monitor-options">
        <div className="audit-window" role="group" aria-label="统计窗口">
          {(["10s", "30s"] as const).map((size) => <button type="button" key={size} aria-pressed={windowSize === size}
            onClick={() => {
              if (size === windowSize) return;
              setResult(initialResult);
              setWindowSize(size);
            }}>{size}</button>)}
        </div>
        <form onSubmit={(event) => { event.preventDefault(); applyThreshold(); }}>
          <label htmlFor="audit-threshold">阈值</label>
          <input id="audit-threshold" inputMode="numeric" maxLength={4} value={thresholdInput}
            aria-invalid={thresholdError} aria-describedby={thresholdError ? "audit-threshold-error" : undefined}
            onChange={(event) => { setThresholdInput(event.target.value); setThresholdError(false); }} />
          <button type="submit">应用</button>
        </form>
      </div>
      {thresholdError && <p id="audit-threshold-error" role="alert" className="audit-error">请输入 2～1000 的整数。</p>}
      <dl className="audit-monitor-meta">
        <div><dt>窗口弹幕（已入库）</dt><dd>{data?.total_messages ?? "—"}{data && " 条"}</dd></div>
        <div><dt>最近成功统计</dt><dd>{data ? formatAuditTime(data.generated_at) : "—"}</dd></div>
        <div><dt>窗口（北京时间）</dt><dd>{data ? `(${formatAuditTime(data.window_start)}, ${formatAuditTime(data.window_end)}]` : "—"}</dd></div>
      </dl>
      {stale && <p className="audit-stale" role="status">数据已过期，显示上一次成功统计。</p>}
      {statusText && <p className="audit-muted" role="status">{statusText}</p>}
      {data?.total_messages === 0 && !stale && <p className="audit-muted">当前窗口暂无弹幕。</p>}
    </section>
    <section className="audit-panel audit-board" aria-labelledby="audit-users-heading">
      <div className="audit-panel-header"><h2 id="audit-users-heading">高频用户榜</h2>
        {data?.users_truncated && <span className="audit-muted">仅展示部分排行</span>}
      </div>
      <div className="audit-board-scroll" tabIndex={0} aria-label="高频用户排行">
        {data?.high_frequency_users.length ? <ol>{data.high_frequency_users.map((entry) => <li key={entry.sender_uid}>
          <button type="button" className="audit-rank-row" onClick={() => onRelated({ uid: entry.sender_uid, keyword: "" })}>
            <span className="audit-text">{entry.sender_uid}</span><strong>{entry.count} 次</strong>
          </button>
        </li>)}</ol> : <p className="audit-empty">{data ? stale ? "上次统计无命中。" : "当前窗口无命中。" : "暂无统计结果。"}</p>}
      </div>
    </section>
    <section className="audit-panel audit-board" aria-labelledby="audit-contents-heading">
      <div className="audit-panel-header"><h2 id="audit-contents-heading">高频内容榜</h2>
        {data?.contents_truncated && <span className="audit-muted">仅展示部分排行</span>}
      </div>
      <div className="audit-board-scroll" tabIndex={0} aria-label="高频内容排行">
        {data?.high_frequency_contents.length ? <ol>{data.high_frequency_contents.map((entry) => <li key={entry.content}>
          <button type="button" className="audit-rank-row" onClick={() => onRelated({ uid: "", keyword: entry.content })}>
            <span className="audit-text">{entry.content || "（空文本）"}</span>
            <span className="audit-rank-count"><strong>{entry.count} 次</strong><small>{entry.unique_sender_count} 位有效 UID</small></span>
          </button>
        </li>)}</ol> : <p className="audit-empty">{data ? stale ? "上次统计无命中。" : "当前窗口无命中。" : "暂无统计结果。"}</p>}
      </div>
    </section>
  </aside>;
}
