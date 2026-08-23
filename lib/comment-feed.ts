import type { CommentFeedItem } from "@/lib/comment-types";

const DEFAULT_DANMAKU_LIMIT = 24;
const MAX_COMMENT_BUBBLES = 16;

export type DanmakuFeedItem =
  | { id: string; kind: "static"; text: string }
  | {
      id: string;
      kind: "comment";
      text: string;
      personName: string;
      personSlug: string;
    };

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

export function createDanmakuFeedItems(
  curatedMessages: string[],
  comments: CommentFeedItem[],
  limit = DEFAULT_DANMAKU_LIMIT,
) {
  const seen = new Set<string>();
  const items: DanmakuFeedItem[] = [];

  for (const comment of comments) {
    const text = formatCommentForDanmaku(comment);
    if (seen.has(text)) continue;
    seen.add(text);
    items.push({
      id: `comment-${comment.id}`,
      kind: "comment",
      text,
      personName: comment.personName,
      personSlug: comment.personSlug,
    });
    if (items.length >= Math.min(limit, MAX_COMMENT_BUBBLES)) break;
  }
  for (const [index, text] of curatedMessages.entries()) {
    if (items.length >= limit) break;
    if (seen.has(text)) continue;
    seen.add(text);
    items.push({ id: `static-${index}`, kind: "static", text });
  }
  return items;
}
