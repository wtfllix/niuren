"use client";

import { useEffect, useState } from "react";
import type { AdminComment, CommentStatus } from "@/lib/comment-types";

const filters: Array<{ status: CommentStatus; label: string }> = [
  { status: "pending", label: "待审核" },
  { status: "approved", label: "已通过" },
  { status: "rejected", label: "已拒绝" },
];

function formatReviewDate(value: string) {
  return new Intl.DateTimeFormat("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
}

export function CommentManager() {
  const [status, setStatus] = useState<CommentStatus>("pending");
  const [comments, setComments] = useState<AdminComment[]>([]);
  const [reviewer, setReviewer] = useState("");
  const [loading, setLoading] = useState(true);
  const [actingId, setActingId] = useState<string | null>(null);
  const [message, setMessage] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    void fetch(`/api/manage/comments?status=${status}`, {
      cache: "no-store",
      signal: controller.signal,
    }).then(async (response) => {
      const result = await response.json() as { comments?: AdminComment[]; reviewer?: string; error?: string };
      if (!response.ok || !result.comments) throw new Error(result.error ?? "留言读取失败。");
      setComments(result.comments);
      setReviewer(result.reviewer ?? "");
    }).catch((error: unknown) => {
      if (error instanceof DOMException && error.name === "AbortError") return;
      setMessage(error instanceof Error ? error.message : "留言读取失败。");
    }).finally(() => setLoading(false));
    return () => controller.abort();
  }, [status]);

  const review = async (commentId: string, nextStatus: "approved" | "rejected") => {
    if (actingId) return;
    setActingId(commentId);
    setMessage("");
    try {
      const response = await fetch("/api/manage/comments", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: commentId, status: nextStatus }),
      });
      const result = await response.json() as { ok?: boolean; error?: string };
      if (!response.ok || !result.ok) throw new Error(result.error ?? "审核操作失败。");
      setComments((current) => current.filter((comment) => comment.id !== commentId));
      setMessage(nextStatus === "approved" ? "留言已通过并上墙。" : "留言已拒绝。");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "审核操作失败。");
    } finally {
      setActingId(null);
    }
  };

  return (
    <section className="comment-manager">
      <header className="comment-manager-toolbar">
        <div>
          <strong>远程留言审核</strong>
          <span>{reviewer ? `当前管理员：${reviewer}` : "正在确认管理员身份"}</span>
        </div>
        <nav aria-label="留言状态筛选">
          {filters.map((filter) => (
            <button
              type="button"
              key={filter.status}
              className={status === filter.status ? "is-active" : ""}
              onClick={() => {
                if (filter.status === status) return;
                setLoading(true);
                setMessage("");
                setStatus(filter.status);
              }}
            >
              {filter.label}
            </button>
          ))}
        </nav>
      </header>

      {message ? <p className="manager-message is-warning" role="status">{message}</p> : null}
      {loading ? <div className="manager-empty">正在读取留言…</div> : comments.length ? (
        <ol className="comment-manager-list">
          {comments.map((comment) => (
            <li key={comment.id}>
              <header>
                <strong>{comment.personName}</strong>
                <time dateTime={comment.createdAt}>{formatReviewDate(comment.createdAt)}</time>
              </header>
              <p>{comment.content}</p>
              <footer>
                {comment.status !== "rejected" ? (
                  <button
                    className="comment-reject"
                    type="button"
                    disabled={actingId === comment.id}
                    onClick={() => void review(comment.id, "rejected")}
                  >
                    拒绝
                  </button>
                ) : null}
                {comment.status !== "approved" ? (
                  <button
                    className="comment-approve"
                    type="button"
                    disabled={actingId === comment.id}
                    onClick={() => void review(comment.id, "approved")}
                  >
                    通过并上墙
                  </button>
                ) : null}
              </footer>
            </li>
          ))}
        </ol>
      ) : <div className="manager-empty">这个分类暂时没有留言。</div>}
    </section>
  );
}
