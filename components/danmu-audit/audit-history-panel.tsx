"use client";

import { Fragment, useCallback, useEffect, useId, useRef, useState } from "react";
import { Copy, RotateCw } from "lucide-react";
import {
  AUDIT_API, AUDIT_HISTORY_SIZE, AUDIT_KEYWORD_MAX, AUDIT_SENDER_NAME_MAX, AUDIT_UID_MAX,
  type AuditCursor, type AuditFilters, type AuditHistory, type AuditHistoryScope,
  type AuditMessage, type AuditOrder,
} from "@/lib/danmu/audit-types";
import { AuditRequestError, auditRequest, formatAuditTime } from "./audit-browser";

const emptyFilters: AuditFilters = { uid: "", keyword: "" };
const defaultScope: AuditHistoryScope = { order: "desc", dayOffset: 0 };
type Query = { filters: AuditFilters; scope: AuditHistoryScope; related: boolean; snapshot?: string; stack: (AuditCursor | null)[] };
type Result = { query: Query; page: AuditHistory | null; loading: boolean; error: string; retry?: Query };

function contextTime(time: string, minutes: number) {
  const shifted = new Date(Date.parse(time) + minutes * 60_000).toISOString();
  return shifted.replace("Z", time.slice(-4));
}

function Highlight({ content, keyword }: { content: string; keyword: string }) {
  if (!keyword) return content;
  const escaped = keyword.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const matches = content.matchAll(new RegExp(escaped, "giu"));
  const pieces: React.ReactNode[] = [];
  let end = 0;
  for (const match of matches) {
    pieces.push(<Fragment key={match.index}>{content.slice(end, match.index)}<mark>{match[0]}</mark></Fragment>);
    end = match.index + match[0].length;
  }
  return <>{pieces}{content.slice(end)}</>;
}

function AuditContext({ message, onClose, onUnauthorized }: {
  message: AuditMessage;
  onClose: () => void;
  onUnauthorized: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [onlySender, setOnlySender] = useState(false);
  const title = useId();
  useEffect(() => { dialog.current?.showModal(); }, []);

  return <dialog ref={dialog} className="audit-context" aria-labelledby={title} onClose={onClose}>
    <header className="audit-context-header">
      <h2 id={title}>弹幕上下文</h2>
      <button type="button" onClick={() => dialog.current?.close()}>返回搜索结果</button>
    </header>
    <div className="audit-context-tools">
      <div className="audit-window" aria-label="上下文范围" role="group">
        <button type="button" aria-pressed={!onlySender} onClick={() => setOnlySender(false)}>全直播间</button>
        <button type="button" aria-pressed={onlySender} disabled={!message.sender_uid}
          onClick={() => setOnlySender(true)}>只看该用户</button>
      </div>
      <p className="audit-muted">原弹幕前后各 2 分钟 · 最早在前</p>
    </div>
    <p className="audit-context-original audit-text"><strong>原弹幕</strong>{" "}
      <time dateTime={message.occurred_at}>{formatAuditTime(message.occurred_at)}</time>{" "}
      {message.sender_name} · {message.content}
    </p>
    <AuditHistoryPanel key={String(onlySender)} onUnauthorized={onUnauthorized}
      contextMessage={message} related={{ uid: onlySender ? message.sender_uid ?? "" : "", keyword: "" }} />
  </dialog>;
}

export function AuditHistoryPanel({ onUnauthorized, related, contextMessage }: {
  onUnauthorized: () => void;
  related?: AuditFilters;
  contextMessage?: AuditMessage;
}) {
  const heading = useId();
  const [initialQuery] = useState<Query>(() => ({
    filters: related ?? emptyFilters,
    related: Boolean(related),
    scope: contextMessage ? {
      order: "asc", range: {
        from: contextTime(contextMessage.occurred_at, -2), to: contextTime(contextMessage.occurred_at, 2),
      },
    } : defaultScope,
    stack: [null],
  }));
  const [draft, setDraft] = useState(initialQuery.filters);
  const [datePreset, setDatePreset] = useState("0");
  const [order, setOrder] = useState<AuditOrder>("desc");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [context, setContext] = useState<AuditMessage | null>(null);
  const [result, setResult] = useState<Result>({ query: initialQuery, page: null, loading: true, error: "" });
  const [copyStatus, setCopyStatus] = useState("");
  const pending = useRef<AbortController | null>(null);
  const viewport = useRef<HTMLDivElement>(null);

  const requestPage = useCallback((query: Query) => {
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;

    void auditRequest<AuditHistory>(`${AUDIT_API}/messages`, {
      method: "POST",
      signal: controller.signal,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...query.filters, ...query.scope, snapshot: query.snapshot, cursor: query.stack.at(-1) ?? undefined }),
    }).then((page) => {
      if (pending.current !== controller) return;
      if (viewport.current) viewport.current.scrollTop = 0;
      setResult({ query: { ...query, snapshot: page.snapshot }, page, loading: false, error: "" });
    }, (error: unknown) => {
      if (pending.current !== controller || controller.signal.aborted) return;
      if (error instanceof AuditRequestError && error.status === 401) {
        onUnauthorized();
        return;
      }
      const message = error instanceof AuditRequestError ? error.message : "历史查询失败，请检查网络后重试。";
      setResult((current) => ({ ...current, loading: false, error: message, retry: query }));
    });
  }, [onUnauthorized]);

  useEffect(() => {
    requestPage(initialQuery);
    return () => {
      pending.current?.abort();
      pending.current = null;
    };
  }, [initialQuery, requestPage]);

  const { page, query, loading, error, retry } = result;
  function run(query: Query) {
    setCopyStatus("");
    setResult((current) => ({ ...current, loading: true, error: "", retry: undefined }));
    requestPage(query);
  }

  function search() {
    const scope: AuditHistoryScope = datePreset === "custom"
      ? { order, range: {
        from: new Date(`${start}+08:00`).toISOString(),
        to: new Date(`${end}+08:00`).toISOString(),
      } }
      : { order, dayOffset: Number(datePreset) };
    run({ filters: draft, scope, related: false, stack: [null] });
  }

  function reset() {
    setDraft(emptyFilters);
    setDatePreset("0");
    setOrder("desc");
    setStart("");
    setEnd("");
    run({ filters: emptyFilters, scope: defaultScope, related: false, stack: [null] });
  }

  async function copyUid(uid: string) {
    try {
      await navigator.clipboard.writeText(uid);
      setCopyStatus("UID 已复制");
    } catch {
      setCopyStatus("复制失败，请选中 UID 手动复制。");
    }
  }

  return <>
    {!contextMessage && <form className="audit-query" aria-label="历史弹幕筛选" onSubmit={(event) => {
      event.preventDefault();
      search();
    }}>
      <label htmlFor="audit-uid">用户 UID
        <input id="audit-uid" value={draft.uid} maxLength={AUDIT_UID_MAX} placeholder="精确匹配"
          onChange={(event) => setDraft({ ...draft, uid: event.target.value })} />
      </label>
      <label htmlFor="audit-sender-name">发送者昵称
        <input id="audit-sender-name" value={draft.senderName ?? ""} maxLength={AUDIT_SENDER_NAME_MAX}
          placeholder="可输入部分昵称" onChange={(event) => setDraft({ ...draft, senderName: event.target.value })} />
      </label>
      <label htmlFor="audit-keyword">弹幕内容关键词
        <textarea id="audit-keyword" value={draft.keyword} rows={1} maxLength={AUDIT_KEYWORD_MAX}
          placeholder="字面量匹配"
          onChange={(event) => setDraft({ ...draft, keyword: event.target.value })}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              event.currentTarget.form?.requestSubmit();
            }
          }} />
      </label>
      <label>日期范围
        <select value={datePreset} onChange={(event) => setDatePreset(event.target.value)}>
          <option value="0">今天</option>
          <option value="1">昨天</option>
          <option value="custom">自定义</option>
        </select>
      </label>
      <label>时间排序
        <select value={order} onChange={(event) => setOrder(event.target.value as AuditOrder)}>
          <option value="desc">最新在前</option>
          <option value="asc">最早在前</option>
        </select>
      </label>
      {datePreset === "custom" && <div className="audit-date-range">
        <label>开始时间<input type="datetime-local" required value={start} max={end || undefined}
          onChange={(event) => setStart(event.target.value)} /></label>
        <label>结束时间<input type="datetime-local" required value={end} min={start || undefined}
          onChange={(event) => setEnd(event.target.value)} /></label>
      </div>}
      <div className="audit-query-actions">
        <button type="submit" className="audit-primary">查询</button>
        <button type="button" onClick={reset}>重置</button>
      </div>
      <p className="audit-muted">北京时间 · 保留最近 30 天</p>
    </form>}
    <section className="audit-panel audit-history" aria-labelledby={heading}>
      <div className="audit-panel-header">
        <div>
          <h2 id={heading}>{contextMessage ? "上下文记录" : query.related ? "相关弹幕查询结果" : "历史弹幕"}</h2>
          <p className="audit-muted">北京时间（UTC+8）{page?.range && ` · ${formatAuditTime(page.range.from)} 至 ${formatAuditTime(page.range.to)}`}
            {!contextMessage && ` · ${query.scope.order === "asc" ? "最早在前" : "最新在前"}`}
            {query.related && query.filters.keyword ? " · 按原文做字面量子字符串匹配" : ""}</p>
        </div>
        <button type="button" onClick={() => run({ ...query, snapshot: undefined, stack: [null] })}>
          <RotateCw size={14} aria-hidden="true" /> 刷新查询
        </button>
      </div>
      <div className="audit-history-scroll" ref={viewport} tabIndex={0} aria-label="历史弹幕结果" aria-busy={loading}>
        <table>
          <thead><tr><th scope="col">发送时间</th><th scope="col">发送者昵称</th><th scope="col">弹幕内容</th></tr></thead>
          <tbody>
            {page?.messages.map((row) => <tr key={`${row.occurred_at}|${row.ingest_id}`}
              className={row.ingest_id === contextMessage?.ingest_id && row.occurred_at === contextMessage.occurred_at ? "audit-context-selected" : undefined}>
              <td><time dateTime={row.occurred_at}>{formatAuditTime(row.occurred_at)}</time></td>
              <td className="audit-sender">
                <span>{row.sender_name?.trim() || "—"}</span>
                {row.sender_uid && <details className="audit-sender-details">
                  <summary>查看 UID</summary>
                  <span className="audit-uid">
                    <span>{row.sender_uid}</span>
                    <button type="button" aria-label={`复制 UID ${row.sender_uid}`} title="复制 UID"
                      onClick={() => void copyUid(row.sender_uid!)}>
                      <Copy size={13} aria-hidden="true" />
                    </button>
                  </span>
                </details>}
              </td>
              <td className="audit-text">
                <span><Highlight content={row.content} keyword={query.filters.keyword} /></span>
                {!contextMessage && <button className="audit-context-link" type="button"
                  onClick={() => setContext(row)}>查看上下文</button>}
              </td>
            </tr>)}
          </tbody>
        </table>
        {loading && <p className="audit-empty" role="status">正在查询…</p>}
        {page && !page.messages.length && !loading && !error && <p className="audit-empty" role="status">没有符合条件的弹幕。</p>}
      </div>
      <div className="audit-pagination">
        <div>
          <span className="audit-muted" role="status">{copyStatus || `第 ${query.stack.length} 页${page ? ` · 本页 ${page.messages.length} 条` : ` · 每页 ${AUDIT_HISTORY_SIZE} 条`}`}</span>
          {error && <p className="audit-error" role="alert">{error}</p>}
        </div>
        <div>
          {retry && <button type="button" onClick={() => run(retry)}>重试查询</button>}
          <button type="button" disabled={loading || query.stack.length <= 1}
            onClick={() => void run({ ...query, stack: query.stack.slice(0, -1) })}>上一页</button>
          <button type="button" disabled={loading || !page?.next}
            onClick={() => page?.next && void run({ ...query, stack: [...query.stack, page.next] })}>下一页</button>
          {page && !page.next && page.olderDay && <button type="button" disabled={loading}
            onClick={() => page.olderDay && run({
              ...query, scope: { order: query.scope.order, date: page.olderDay }, snapshot: undefined, stack: [null],
            })}>继续查 {page.olderDay}</button>}
          {page && !page.next && !page.olderDay && !("range" in query.scope) &&
            <span className="audit-muted">已到保留边界</span>}
        </div>
      </div>
    </section>
    {context && <AuditContext message={context} onClose={() => setContext(null)} onUnauthorized={onUnauthorized} />}
  </>;
}
