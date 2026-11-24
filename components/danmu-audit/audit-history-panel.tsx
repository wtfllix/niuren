"use client";

import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { Copy, RotateCw } from "lucide-react";
import {
  AUDIT_API, AUDIT_HISTORY_SIZE, AUDIT_KEYWORD_MAX, AUDIT_UID_MAX,
  type AuditCursor, type AuditFilters, type AuditHistory,
} from "@/lib/danmu/audit-types";
import { AuditRequestError, auditRequest, formatAuditTime } from "./audit-browser";

const emptyFilters: AuditFilters = { uid: "", keyword: "" };
type Query = { filters: AuditFilters; related: boolean; snapshot?: string; stack: (AuditCursor | null)[] };
type Result = { query: Query; page: AuditHistory | null; loading: boolean; error: string };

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

export function AuditHistoryPanel({ onUnauthorized, related }: {
  onUnauthorized: () => void;
  related?: AuditFilters;
}) {
  const [initialQuery] = useState<Query>(() => ({ filters: related ?? emptyFilters, related: Boolean(related), stack: [null] }));
  const [draft, setDraft] = useState(initialQuery.filters);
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
      body: JSON.stringify({ ...query.filters, snapshot: query.snapshot, cursor: query.stack.at(-1) ?? undefined }),
    }).then((page) => {
      if (pending.current !== controller) return;
      setResult({ query: { ...query, snapshot: page.snapshot }, page, loading: false, error: "" });
    }, (error: unknown) => {
      if (pending.current !== controller || controller.signal.aborted) return;
      if (error instanceof AuditRequestError && error.status === 401) {
        onUnauthorized();
        return;
      }
      const message = error instanceof AuditRequestError ? error.message : "历史查询失败，请检查网络后重试。";
      setResult({ query, page: null, loading: false, error: message });
    });
  }, [onUnauthorized]);

  useEffect(() => {
    requestPage(initialQuery);
    return () => {
      pending.current?.abort();
      pending.current = null;
    };
  }, [initialQuery, requestPage]);

  const { page, query, loading, error } = result;
  function run(query: Query) {
    setCopyStatus("");
    setResult({ query, page: null, loading: true, error: "" });
    if (viewport.current) viewport.current.scrollTop = 0;
    requestPage(query);
  }

  function search(filters: AuditFilters) {
    setDraft(filters);
    run({ filters, related: false, stack: [null] });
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
    <form className="audit-query" aria-label="历史弹幕筛选" onSubmit={(event) => {
      event.preventDefault();
      search(draft);
    }}>
      <label htmlFor="audit-uid">用户 UID
        <input id="audit-uid" value={draft.uid} maxLength={AUDIT_UID_MAX} placeholder="精确匹配"
          onChange={(event) => setDraft({ ...draft, uid: event.target.value })} />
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
      <div className="audit-query-actions">
        <button type="submit" className="audit-primary">查询</button>
        <button type="button" onClick={() => search(emptyFilters)}>重置</button>
      </div>
      <p className="audit-muted">最近 30 天已保留的弹幕</p>
    </form>
    <section className="audit-panel audit-history" aria-labelledby="audit-history-heading">
      <div className="audit-panel-header">
        <div>
          <h2 id="audit-history-heading">{query.related ? "相关弹幕查询结果" : "历史弹幕"}</h2>
          <p className="audit-muted">北京时间（UTC+8）{query.related && query.filters.keyword ? " · 按原文做字面量子字符串匹配" : ""}</p>
        </div>
        <button type="button" onClick={() => void run({ filters: query.filters, related: query.related, stack: [null] })}>
          <RotateCw size={14} aria-hidden="true" /> 刷新查询
        </button>
      </div>
      <div className="audit-history-scroll" ref={viewport} tabIndex={0} aria-label="历史弹幕结果" aria-busy={loading}>
        <table>
          <thead><tr><th scope="col">发送时间</th><th scope="col">用户 UID</th><th scope="col">弹幕内容</th></tr></thead>
          <tbody>
            {page?.messages.map((row) => <tr key={`${row.occurred_at}|${row.ingest_id}`}>
              <td><time dateTime={row.occurred_at}>{formatAuditTime(row.occurred_at)}</time></td>
              <td>{row.sender_uid ? <span className="audit-uid">
                <span>{row.sender_uid}</span>
                <button type="button" aria-label={`复制 UID ${row.sender_uid}`} title="复制 UID" onClick={() => void copyUid(row.sender_uid!)}>
                  <Copy size={13} aria-hidden="true" />
                </button>
              </span> : "—"}</td>
              <td className="audit-text"><Highlight content={row.content} keyword={query.filters.keyword} /></td>
            </tr>)}
          </tbody>
        </table>
        {loading && <p className="audit-empty" role="status">正在查询…</p>}
        {error && <p className="audit-empty audit-error" role="alert">{error}</p>}
        {page && !page.messages.length && <p className="audit-empty" role="status">没有符合条件的弹幕。</p>}
      </div>
      <div className="audit-pagination">
        <span className="audit-muted" role="status">{copyStatus || `第 ${query.stack.length} 页${page ? ` · 本页 ${page.messages.length} 条` : ` · 每页 ${AUDIT_HISTORY_SIZE} 条`}`}</span>
        <div>
          <button type="button" disabled={loading || query.stack.length <= 1}
            onClick={() => void run({ ...query, stack: query.stack.slice(0, -1) })}>上一页</button>
          <button type="button" disabled={loading || !page?.next}
            onClick={() => page?.next && void run({ ...query, stack: [...query.stack, page.next] })}>下一页</button>
        </div>
      </div>
    </section>
  </>;
}
