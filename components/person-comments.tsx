"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { COMMENT_MAX_LENGTH, type CommentTimeOrder, type PublicCommentsResponse } from "@/lib/comment-types";
import type { InteractionReward } from "@/lib/interaction-rewards";
import { notifyPointReward } from "@/lib/point-feedback";

type SubmissionResponse = {
  error?: string;
  message?: string;
  pending?: boolean;
  reward?: InteractionReward;
};

const INITIAL_VISIBLE_COMMENTS = 3;
const COMMENTS_PER_PAGE = 6;

export function formatCommentDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.valueOf())) return "";
  return new Intl.DateTimeFormat("zh-CN", {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

export function useCommentsBoard({
  endpoint,
  sortable = false,
}: {
  endpoint: string;
  sortable?: boolean;
}) {
  const [order, setOrder] = useState<CommentTimeOrder>("desc");
  const [comments, setComments] = useState<PublicCommentsResponse["comments"]>([]);
  const [count, setCount] = useState(0);
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [visibleCount, setVisibleCount] = useState(INITIAL_VISIBLE_COMMENTS);
  const [currentPage, setCurrentPage] = useState(0);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [content, setContent] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState("");

  const loadPage = useCallback(async (cursor?: string, signal?: AbortSignal) => {
    const query = new URLSearchParams();
    if (cursor) query.set("cursor", cursor);
    if (sortable) query.set("order", order);
    const response = await fetch(`${endpoint}${query.size ? `?${query}` : ""}`, {
      cache: "no-store",
      signal,
    });
    const result = await response.json() as PublicCommentsResponse;
    if (!response.ok || !result.enabled) throw new Error(result.error ?? "留言暂时无法读取。");
    return result;
  }, [endpoint, order, sortable]);

  useEffect(() => {
    const controller = new AbortController();
    void loadPage(undefined, controller.signal).then((result) => {
      if (controller.signal.aborted) return;
      setComments(result.comments);
      setCount(result.count);
      setNextCursor(result.nextCursor);
      setHasMore(result.hasMore);
      setVisibleCount(INITIAL_VISIBLE_COMMENTS);
      setCurrentPage(0);
      setEnabled(true);
    }).catch((error: unknown) => {
      if (controller.signal.aborted) return;
      if (error instanceof DOMException && error.name === "AbortError") return;
      setEnabled(false);
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [loadPage]);

  const changeOrder = useCallback((nextOrder: CommentTimeOrder) => {
    setOrder((prev) => {
      if (prev === nextOrder) return prev;
      setLoading(true);
      setMessage("");
      return nextOrder;
    });
  }, []);

  const showMore = useCallback(() => {
    setVisibleCount((current) => Math.min(current + 5, COMMENTS_PER_PAGE, comments.length));
  }, [comments.length]);

  const goToPrevPage = useCallback(() => {
    setCurrentPage((page) => Math.max(0, page - 1));
  }, []);

  const goToNextPage = useCallback(async () => {
    if (loadingMore || currentPage + 1 >= Math.ceil(count / COMMENTS_PER_PAGE)) return;
    const nextPage = currentPage + 1;
    const requiredCommentCount = Math.min((nextPage + 1) * COMMENTS_PER_PAGE, count);
    if (comments.length >= requiredCommentCount) {
      setCurrentPage(nextPage);
      return;
    }
    if (!hasMore || !nextCursor) return;
    setLoadingMore(true);
    setMessage("");
    try {
      const result = await loadPage(nextCursor);
      const known = new Set(comments.map((comment) => comment.id));
      const combined = [
        ...comments,
        ...result.comments.filter((comment) => !known.has(comment.id)),
      ];
      setComments(combined);
      setCount(result.count);
      setNextCursor(result.nextCursor);
      setHasMore(result.hasMore);
      setCurrentPage(nextPage);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "下一页留言加载失败，请稍后重试。");
    } finally {
      setLoadingMore(false);
    }
  }, [comments, count, currentPage, hasMore, loadPage, loadingMore, nextCursor]);

  const pageCount = Math.max(1, Math.ceil(count / COMMENTS_PER_PAGE));
  const pageStart = currentPage * COMMENTS_PER_PAGE;
  const currentComments = comments.slice(pageStart, pageStart + COMMENTS_PER_PAGE);
  const displayedComments = currentPage === 0
    ? currentComments.slice(0, visibleCount)
    : currentComments;
  const canRevealMore = currentPage === 0 && visibleCount < currentComments.length;
  const showPagination = pageCount > 1 && (currentPage > 0 || !canRevealMore);

  const submit = useCallback(async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting || content.trim().length < 2) return;
    setSubmitting(true);
    setMessage("");
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content }),
      });
      const result = await response.json() as SubmissionResponse;
      if (!response.ok || !result.pending) throw new Error(result.error ?? "留言提交失败。");
      setContent("");
      if (endpoint.startsWith("/api/v1/events/")) notifyPointReward(result.reward, "留言提交成功，");
      setMessage(result.message ?? "留言已提交，审核通过后会显示在这里。");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "留言提交失败，请稍后重试。");
    } finally {
      setSubmitting(false);
    }
  }, [content, endpoint, submitting]);

  return {
    order,
    changeOrder,
    comments,
    displayedComments,
    count,
    enabled,
    loading,
    loadingMore,
    unavailable: !loading && enabled === false,
    currentPage,
    pageCount,
    canRevealMore,
    showPagination,
    showMore,
    goToPrevPage,
    goToNextPage,
    content,
    setContent,
    submitting,
    message,
    submit,
  };
}

export function useEventComments(eventId: string) {
  return useCommentsBoard({
    endpoint: `/api/v1/events/${encodeURIComponent(eventId)}/comments`,
    sortable: true,
  });
}

type CommentsBoardProps = {
  entityId: string;
  endpoint: string;
  heading: string;
  formLabel: string;
  ariaLabel: string;
  sortable?: boolean;
  showUnavailableState?: boolean;
};

function CommentsBoard({ entityId, endpoint, heading, formLabel, ariaLabel, sortable = false, showUnavailableState = false }: CommentsBoardProps) {
  const {
    order,
    changeOrder,
    comments,
    displayedComments,
    count,
    enabled,
    loading,
    loadingMore,
    unavailable,
    currentPage,
    pageCount,
    canRevealMore,
    showPagination,
    showMore,
    goToPrevPage,
    goToNextPage,
    content,
    setContent,
    submitting,
    message,
    submit,
  } = useCommentsBoard({ endpoint, sortable });

  if (!loading && enabled === false && !showUnavailableState) return null;

  return (
    <section className="person-comments" aria-label={ariaLabel} aria-busy={loading || submitting}>
      <header>
        <div>
          <strong>{heading}</strong>
          {enabled ? <span>{count} 条已上墙</span> : unavailable ? <span>暂不可用</span> : null}
        </div>
        <small>审核后展示</small>
      </header>

      {sortable && !unavailable ? (
        <div className="person-comments-sort" role="group" aria-label="留言时间排序">
          {(["desc", "asc"] as const).map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={order === value}
              disabled={loading || loadingMore}
              onClick={() => changeOrder(value)}
            >
              {value === "desc" ? "最新在前" : "最早在前"}
            </button>
          ))}
        </div>
      ) : null}

      {loading ? <p className="person-comments-loading">正在翻留言簿…</p> : unavailable ? (
        <>
          <p className="person-comments-empty">留言服务暂时不可用，待服务恢复后即可查看与发表留言。</p>
          <form className="person-comment-form" onSubmit={(event) => event.preventDefault()}>
            <label htmlFor={`comment-${entityId}`}>{formLabel}</label>
            <textarea
              id={`comment-${entityId}`}
              rows={2}
              maxLength={COMMENT_MAX_LENGTH}
              value=""
              placeholder="留言服务恢复后可在此写下你的回忆"
              readOnly
              disabled
            />
            <div>
              <span>0/{COMMENT_MAX_LENGTH}</span>
              <button type="submit" disabled>
                提交留言
              </button>
            </div>
          </form>
        </>
      ) : (
        <>
          {comments.length ? (
            <ol className="person-comment-list">
              {displayedComments.map((comment) => (
                <li key={comment.id}>
                  <p>{comment.content}</p>
                  <time dateTime={comment.createdAt}>{formatCommentDate(comment.createdAt)}</time>
                </li>
              ))}
            </ol>
          ) : <p className="person-comments-empty">还没有留言，来写下第一句吧。</p>}

          {canRevealMore ? (
            <button
              className="person-comments-more"
              type="button"
              onClick={showMore}
            >
              查看更多留言
            </button>
          ) : null}

          {showPagination ? (
            <nav className="person-comments-pagination" aria-label={`${ariaLabel}分页`}>
              <button
                type="button"
                disabled={currentPage === 0 || loadingMore}
                onClick={goToPrevPage}
              >
                上一页
              </button>
              <span aria-live="polite">第 {currentPage + 1} / {pageCount} 页</span>
              <button
                type="button"
                disabled={currentPage + 1 >= pageCount || loadingMore}
                onClick={() => void goToNextPage()}
              >
                {loadingMore ? "加载中…" : "下一页"}
              </button>
            </nav>
          ) : null}

          <form className="person-comment-form" onSubmit={(event) => void submit(event)}>
            <label htmlFor={`comment-${entityId}`}>{formLabel}</label>
            <textarea
              id={`comment-${entityId}`}
              rows={2}
              maxLength={COMMENT_MAX_LENGTH}
              value={content}
              placeholder="友善交流，审核通过后展示"
              onChange={(event) => setContent(event.target.value)}
              disabled={submitting}
            />
            <div>
              <span>{content.length}/{COMMENT_MAX_LENGTH}</span>
              <button type="submit" disabled={submitting || content.trim().length < 2}>
                {submitting ? "提交中…" : "提交留言"}
              </button>
            </div>
          </form>
          {message ? <p className="person-comment-message" role="status">{message}</p> : null}
        </>
      )}
    </section>
  );
}

export function PersonComments({ personId, personName }: { personId: string; personName: string }) {
  return <CommentsBoard
    entityId={personId}
    endpoint={`/api/v1/people/${encodeURIComponent(personId)}/comments`}
    heading="大家怎么说"
    formLabel={`给 ${personName} 留句话`}
    ariaLabel={`${personName}的留言`}
  />;
}

export function EventComments({
  eventId,
  eventTitle,
  showUnavailableState = false,
}: {
  eventId: string;
  eventTitle: string;
  showUnavailableState?: boolean;
}) {
  return <CommentsBoard
    entityId={eventId}
    endpoint={`/api/v1/events/${encodeURIComponent(eventId)}/comments`}
    heading="行程留言板"
    sortable
    showUnavailableState={showUnavailableState}
    formLabel="聊聊这个行程节点"
    ariaLabel={`${eventTitle}的行程留言`}
  />;
}
