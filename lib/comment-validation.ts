import { z } from "zod";
import { COMMENT_MAX_LENGTH } from "@/lib/comment-types";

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
  source: z.enum(["person", "note"]),
  status: z.enum(["approved", "rejected"]),
}).strict();
