"use client";

import { useEffect, useState } from "react";
import type {
  AdminModerationItem,
  CommentStatus,
  ModerationSource,
} from "@/lib/comment-types";

const filters: Array<{ status: CommentStatus; label: string }> = [
  { status: "pending", label: "待审核" },
  { status: "approved", label: "已通过" },
  { status: "rejected", label: "已拒绝" },
];

const sourceFilters: Array<{ source: ModerationSource | "all"; label: string }> = [
  { source: "all", label: "全部留言" },
  { source: "person", label: "嘉宾留言" },
  { source: "note", label: "给牛人的便利贴" },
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
  const [source, setSource] = useState<ModerationSource | "all">("all");
  const [comments, setComments] = useState<AdminModerationItem[]>([]);
  const [reviewer, setReviewer] = useState("");
  const [loading, setLoading] = useState(true);
  const [actingId, setActingId] = useState<string | null>(null);
  const [message, setMessage] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    void fetch(`/api/manage/comments?status=${status}&source=${source}`, {
      cache: "no-store",
      signal: controller.signal,
    }).then(async (response) => {
      const result = await response.json() as {
        comments?: AdminModerationItem[];
        reviewer?: string;
        error?: string;
      };
      if (!response.ok || !result.comments) throw new Error(result.error ?? "留言读取失败。");
      setComments(result.comments);
      setReviewer(result.reviewer ?? "");
    }).catch((error: unknown) => {
      if (error instanceof DOMException && error.name === "AbortError") return;
      setMessage(error instanceof Error ? error.message : "留言读取失败。");
    }).finally(() => setLoading(false));
    return () => controller.abort();
  }, [source, status]);

  const review = async (comment: AdminModerationItem, nextStatus: "approved" | "rejected") => {
    if (actingId) return;
    const itemKey = `${comment.source}:${comment.id}`;
    setActingId(itemKey);
    setMessage("");
    try {
      const response = await fetch("/api/manage/comments", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: comment.id, source: comment.source, status: nextStatus }),
      });
      const result = await response.json() as { ok?: boolean; error?: string };
      if (!response.ok || !result.ok) throw new Error(result.error ?? "审核操作失败。");
      setComments((current) => current.filter((item) => (
        item.id !== comment.id || item.source !== comment.source
      )));
      setMessage(nextStatus === "approved" ? "内容已通过并公开展示。" : "内容已拒绝。");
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
        <div className="comment-manager-filters">
          <nav aria-label="留言类型筛选">
            {sourceFilters.map((filter) => (
              <button
                type="button"
                key={filter.source}
                className={source === filter.source ? "is-active" : ""}
                onClick={() => {
                  if (filter.source === source) return;
                  setLoading(true);
                  setMessage("");
                  setSource(filter.source);
                }}
              >
                {filter.label}
              </button>
            ))}
          </nav>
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
        </div>
      </header>

      {message ? <p className="manager-message is-warning" role="status">{message}</p> : null}
      {loading ? <div className="manager-empty">正在读取留言…</div> : comments.length ? (
        <ol className="comment-manager-list">
          {comments.map((comment) => (
            <li key={`${comment.source}:${comment.id}`}>
              <header>
                <div className="comment-manager-item-title">
                  <span className={`is-${comment.source}`}>
                    {comment.source === "note" ? "便利贴" : "嘉宾留言"}
                  </span>
                  <strong>{comment.title}</strong>
                  <small>{comment.subtitle}</small>
                </div>
                <time dateTime={comment.createdAt}>{formatReviewDate(comment.createdAt)}</time>
              </header>
              <p>{comment.content}</p>
              <footer>
                {comment.status !== "rejected" ? (
                  <button
                    className="comment-reject"
                    type="button"
                    disabled={actingId === `${comment.source}:${comment.id}`}
                    onClick={() => void review(comment, "rejected")}
                  >
                    拒绝
                  </button>
                ) : null}
                {comment.status !== "approved" ? (
                  <button
                    className="comment-approve"
                    type="button"
                    disabled={actingId === `${comment.source}:${comment.id}`}
                    onClick={() => void review(comment, "approved")}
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
