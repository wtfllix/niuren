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
  { source: "event", label: "行程留言" },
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

function moderationItemKey(comment: AdminModerationItem) {
  return `${comment.source}:${comment.id}`;
}

async function readManageResponse<Result>(response: Response, fallbackMessage: string) {
  const contentType = response.headers.get("content-type")?.toLowerCase() ?? "";
  if (!contentType.includes("application/json")) {
    if (response.status === 413) {
      throw new Error("一次选择的内容过多，请减少选择数量后重试。");
    }
    if ([401, 403].includes(response.status) || contentType.includes("text/html")) {
      throw new Error("审核登录状态可能已失效，请刷新页面重新登录后重试。");
    }
    throw new Error(`${fallbackMessage}（HTTP ${response.status || "未知"}）`);
  }
  try {
    return await response.json() as Result;
  } catch {
    throw new Error(`${fallbackMessage}：服务器返回内容异常。`);
  }
}

export function CommentManager() {
  const [status, setStatus] = useState<CommentStatus>("pending");
  const [source, setSource] = useState<ModerationSource | "all">("all");
  const [comments, setComments] = useState<AdminModerationItem[]>([]);
  const [reviewer, setReviewer] = useState("");
  const [loading, setLoading] = useState(true);
  const [actingId, setActingId] = useState<string | null>(null);
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(() => new Set());
  const [message, setMessage] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    void fetch(`/api/manage/comments?status=${status}&source=${source}`, {
      cache: "no-store",
      signal: controller.signal,
    }).then(async (response) => {
      const result = await readManageResponse<{
        comments?: AdminModerationItem[];
        reviewer?: string;
        error?: string;
      }>(response, "留言读取失败。");
      if (!response.ok || !result.comments) throw new Error(result.error ?? "留言读取失败。");
      setComments(result.comments);
      setSelectedKeys(new Set());
      setReviewer(result.reviewer ?? "");
    }).catch((error: unknown) => {
      if (error instanceof DOMException && error.name === "AbortError") return;
      setMessage(error instanceof Error ? error.message : "留言读取失败。");
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [source, status]);

  const review = async (comment: AdminModerationItem, nextStatus: "approved" | "rejected") => {
    if (actingId) return;
    const itemKey = moderationItemKey(comment);
    setActingId(itemKey);
    setMessage("");
    try {
      const response = await fetch("/api/manage/comments", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: comment.id, source: comment.source, status: nextStatus }),
      });
      const result = await readManageResponse<{ ok?: boolean; error?: string }>(
        response,
        "审核操作失败。",
      );
      if (!response.ok || !result.ok) throw new Error(result.error ?? "审核操作失败。");
      setComments((current) => current.filter((item) => (
        item.id !== comment.id || item.source !== comment.source
      )));
      setSelectedKeys((current) => {
        const next = new Set(current);
        next.delete(itemKey);
        return next;
      });
      setMessage(nextStatus === "approved" ? "内容已通过并公开展示。" : "内容已拒绝。");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "审核操作失败。");
    } finally {
      setActingId(null);
    }
  };

  const togglePinned = async (comment: AdminModerationItem) => {
    if (actingId || comment.source !== "note" || comment.status !== "approved") return;
    const itemKey = moderationItemKey(comment);
    const nextPinned = !comment.pinnedAt;
    setActingId(`pin:${itemKey}`);
    setMessage("");
    try {
      const response = await fetch("/api/manage/comments", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "pin",
          id: comment.id,
          source: "note",
          pinned: nextPinned,
        }),
      });
      const result = await readManageResponse<{
        ok?: boolean;
        pinnedAt?: string | null;
        error?: string;
      }>(response, "置顶操作失败。");
      if (!response.ok || !result.ok) throw new Error(result.error ?? "置顶操作失败。");
      setComments((current) => current.map((item) => (
        item.id === comment.id && item.source === "note"
          ? { ...item, pinnedAt: result.pinnedAt ?? null }
          : item
      )));
      setMessage(nextPinned ? "便利贴已置顶。" : "已取消便利贴置顶。");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "置顶操作失败。");
    } finally {
      setActingId(null);
    }
  };

  const selectedComments = comments.filter((comment) => (
    selectedKeys.has(moderationItemKey(comment))
  ));
  const allSelected = comments.length > 0 && selectedComments.length === comments.length;

  const toggleSelection = (comment: AdminModerationItem) => {
    if (actingId) return;
    const itemKey = moderationItemKey(comment);
    setSelectedKeys((current) => {
      const next = new Set(current);
      if (next.has(itemKey)) next.delete(itemKey);
      else next.add(itemKey);
      return next;
    });
  };

  const toggleAll = () => {
    if (actingId) return;
    setSelectedKeys(allSelected
      ? new Set()
      : new Set(comments.map(moderationItemKey)));
  };

  const batchReview = async (nextStatus: "approved" | "rejected") => {
    if (actingId || !selectedComments.length) return;
    if (
      nextStatus === "approved"
      && !window.confirm(`确认公开这 ${selectedComments.length} 条内容吗？`)
    ) return;
    setActingId("batch");
    setMessage("");
    try {
      const response = await fetch("/api/manage/comments", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          items: selectedComments.map(({ id, source: itemSource }) => ({ id, source: itemSource })),
          status: nextStatus,
        }),
      });
      const result = await readManageResponse<{
        ok?: boolean;
        updated?: number;
        error?: string;
      }>(response, "批量审核操作失败。");
      if (!response.ok || !result.ok) throw new Error(result.error ?? "批量审核操作失败。");
      const completedKeys = new Set(selectedComments.map(moderationItemKey));
      setComments((current) => current.filter((comment) => (
        !completedKeys.has(moderationItemKey(comment))
      )));
      setSelectedKeys(new Set());
      const count = result.updated ?? selectedComments.length;
      setMessage(nextStatus === "approved"
        ? `已批量通过 ${count} 条内容并公开展示。`
        : `已批量拒绝 ${count} 条内容。`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "批量审核操作失败。");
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
                  setSelectedKeys(new Set());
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
                  setSelectedKeys(new Set());
                  setStatus(filter.status);
                }}
              >
                {filter.label}
              </button>
            ))}
          </nav>
        </div>
      </header>

      {!loading && status === "pending" && comments.length ? (
        <div className="comment-manager-batch" aria-label="批量审核工具">
          <div>
            <button type="button" onClick={toggleAll} disabled={Boolean(actingId)}>
              {allSelected ? "取消全选" : "全选当前列表"}
            </button>
            <span>已选择 {selectedComments.length} 条</span>
          </div>
          <div>
            <button
              className="comment-reject"
              type="button"
              disabled={Boolean(actingId) || !selectedComments.length}
              onClick={() => void batchReview("rejected")}
            >
              批量拒绝
            </button>
            <button
              className="comment-approve"
              type="button"
              disabled={Boolean(actingId) || !selectedComments.length}
              onClick={() => void batchReview("approved")}
            >
              批量通过
            </button>
          </div>
        </div>
      ) : null}

      {message ? <p className="manager-message is-warning" role="status">{message}</p> : null}
      {loading ? <div className="manager-empty">正在读取留言…</div> : comments.length ? (
        <ol className="comment-manager-list">
          {comments.map((comment) => (
            <li
              key={moderationItemKey(comment)}
              className={selectedKeys.has(moderationItemKey(comment)) ? "is-selected" : undefined}
            >
              <header>
                <div className="comment-manager-item-heading">
                  {status === "pending" ? (
                    <input
                      type="checkbox"
                      checked={selectedKeys.has(moderationItemKey(comment))}
                      disabled={Boolean(actingId)}
                      aria-label={`选择：${comment.content}`}
                      onChange={() => toggleSelection(comment)}
                    />
                  ) : null}
                  <div className="comment-manager-item-title">
                    <span className={`is-${comment.source}`}>
                      {comment.source === "note" ? "便利贴" : comment.source === "event" ? "行程留言" : "嘉宾留言"}
                    </span>
                    <strong>{comment.title}</strong>
                    {comment.pinnedAt ? <span className="is-pinned">已置顶</span> : null}
                    <small>{comment.subtitle}</small>
                  </div>
                </div>
                <time dateTime={comment.createdAt}>{formatReviewDate(comment.createdAt)}</time>
              </header>
              <p>{comment.content}</p>
              <footer>
                {comment.source === "note" && comment.status === "approved" ? (
                  <button
                    className="comment-pin"
                    type="button"
                    disabled={Boolean(actingId)}
                    onClick={() => void togglePinned(comment)}
                  >
                    {comment.pinnedAt ? "取消置顶" : "置顶"}
                  </button>
                ) : null}
                {comment.status !== "rejected" ? (
                  <button
                    className="comment-reject"
                    type="button"
                    disabled={Boolean(actingId)}
                    onClick={() => void review(comment, "rejected")}
                  >
                    拒绝
                  </button>
                ) : null}
                {comment.status !== "approved" ? (
                  <button
                    className="comment-approve"
                    type="button"
                    disabled={Boolean(actingId)}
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
