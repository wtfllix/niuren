"use client";

import { FormEvent, useEffect, useState } from "react";
import { COMMENT_MAX_LENGTH, type PublicCommentsResponse } from "@/lib/comment-types";

type SubmissionResponse = {
  error?: string;
  message?: string;
  pending?: boolean;
};

const INITIAL_VISIBLE_COMMENTS = 3;

function formatCommentDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.valueOf())) return "";
  return new Intl.DateTimeFormat("zh-CN", {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

export function PersonComments({ personId, personName }: { personId: string; personName: string }) {
  const [comments, setComments] = useState<PublicCommentsResponse["comments"]>([]);
  const [count, setCount] = useState(0);
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [loading, setLoading] = useState(true);
  const [visibleCount, setVisibleCount] = useState(INITIAL_VISIBLE_COMMENTS);
  const [content, setContent] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    void fetch(`/api/v1/people/${encodeURIComponent(personId)}/comments`, {
      cache: "no-store",
      signal: controller.signal,
    }).then(async (response) => {
      const result = await response.json() as PublicCommentsResponse;
      if (!response.ok || !result.enabled) {
        setEnabled(false);
        return;
      }
      setComments(result.comments);
      setCount(result.count);
      setEnabled(true);
    }).catch((error: unknown) => {
      if (error instanceof DOMException && error.name === "AbortError") return;
      setEnabled(false);
    }).finally(() => setLoading(false));
    return () => controller.abort();
  }, [personId]);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting || content.trim().length < 2) return;
    setSubmitting(true);
    setMessage("");
    try {
      const response = await fetch(`/api/v1/people/${encodeURIComponent(personId)}/comments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content }),
      });
      const result = await response.json() as SubmissionResponse;
      if (!response.ok || !result.pending) throw new Error(result.error ?? "留言提交失败。");
      setContent("");
      setMessage(result.message ?? "留言已提交，审核通过后会显示在这里。");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "留言提交失败，请稍后重试。");
    } finally {
      setSubmitting(false);
    }
  };

  if (!loading && enabled === false) return null;

  return (
    <section className="person-comments" aria-label={`${personName}的留言`} aria-busy={loading || submitting}>
      <header>
        <div>
          <strong>大家怎么说</strong>
          {enabled ? <span>{count} 条已上墙</span> : null}
        </div>
        <small>审核后展示</small>
      </header>

      {loading ? <p className="person-comments-loading">正在翻留言簿…</p> : (
        <>
          {comments.length ? (
            <ol className="person-comment-list">
              {comments.slice(0, visibleCount).map((comment) => (
                <li key={comment.id}>
                  <p>{comment.content}</p>
                  <time dateTime={comment.createdAt}>{formatCommentDate(comment.createdAt)}</time>
                </li>
              ))}
            </ol>
          ) : <p className="person-comments-empty">还没有留言，来写下第一句吧。</p>}

          {visibleCount < comments.length ? (
            <button
              className="person-comments-more"
              type="button"
              onClick={() => setVisibleCount((current) => current + 5)}
            >
              查看更多留言
            </button>
          ) : null}

          <form className="person-comment-form" onSubmit={(event) => void submit(event)}>
            <label htmlFor={`person-comment-${personId}`}>给 {personName} 留句话</label>
            <textarea
              id={`person-comment-${personId}`}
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
