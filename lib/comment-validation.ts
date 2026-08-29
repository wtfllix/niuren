import { z } from "zod";
import { COMMENT_MAX_LENGTH, MODERATION_BATCH_MAX_ITEMS } from "@/lib/comment-types";

const CONTROL_CHARACTERS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/u;
const WEB_ADDRESS = /(?:https?:\/\/|www\.|[A-Za-z0-9-]+\.(?:com|cn|net|org|tv)\b)/iu;

export function normalizeCommentContent(value: string) {
  return value.replace(/\s+/gu, " ").trim();
}

export const commentSubmissionSchema = z.object({
  content: z.string().max(500).transform(normalizeCommentContent).superRefine((value, context) => {
    if (value.length < 2) {
      context.addIssue({ code: "custom", message: "留言至少需要 2 个字符。" });
    }
    if (value.length > COMMENT_MAX_LENGTH) {
      context.addIssue({ code: "custom", message: `留言不能超过 ${COMMENT_MAX_LENGTH} 个字符。` });
    }
    if (CONTROL_CHARACTERS.test(value)) {
      context.addIssue({ code: "custom", message: "留言包含无效字符。" });
    }
    if (WEB_ADDRESS.test(value)) {
      context.addIssue({ code: "custom", message: "留言中暂不支持网址。" });
    }
  }),
}).strict();

export const commentReviewSchema = z.object({
  id: z.string().regex(/^\d+$/),
  status: z.enum(["approved", "rejected"]),
}).strict();

export const moderationReviewSchema = z.object({
  id: z.string().regex(/^\d+$/),
  source: z.enum(["person", "event", "note"]),
  status: z.enum(["approved", "rejected"]),
}).strict();

const moderationReviewItemSchema = z.object({
  id: z.string().regex(/^\d+$/),
  source: z.enum(["person", "event", "note"]),
}).strict();

export const moderationBatchReviewSchema = z.object({
  items: z.array(moderationReviewItemSchema).min(1).max(MODERATION_BATCH_MAX_ITEMS),
  status: z.enum(["approved", "rejected"]),
}).strict().superRefine((value, context) => {
  const known = new Set<string>();
  value.items.forEach((item, index) => {
    const key = `${item.source}:${item.id}`;
    if (known.has(key)) {
      context.addIssue({
        code: "custom",
        path: ["items", index],
        message: "批量审核中包含重复留言。",
      });
    }
    known.add(key);
  });
});

export const moderationPinSchema = z.object({
  action: z.literal("pin"),
  id: z.string().regex(/^\d+$/),
  source: z.literal("note"),
  pinned: z.boolean(),
}).strict();

export const moderationReviewRequestSchema = z.union([
  moderationReviewSchema,
  moderationBatchReviewSchema,
  moderationPinSchema,
]);
