import type { CommentFeedItem } from "@/lib/comment-types";

const DEFAULT_DANMAKU_LIMIT = 40;

export function formatCommentForDanmaku(comment: CommentFeedItem) {
  return `给${comment.personName}：${comment.content}`;
}

export function mergeDanmakuMessages(
  curatedMessages: string[],
  comments: CommentFeedItem[],
  limit = DEFAULT_DANMAKU_LIMIT,
) {
  return Array.from(new Set([
    ...comments.map(formatCommentForDanmaku),
    ...curatedMessages,
  ])).slice(0, limit);
}
