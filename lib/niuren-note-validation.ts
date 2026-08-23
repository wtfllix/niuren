import { z } from "zod";
import {
  NIUREN_NOTE_MAX_LENGTH,
  NIUREN_NOTE_NICKNAME_MAX_LENGTH,
} from "@/lib/niuren-note-types";

const CONTROL_CHARACTERS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/u;
const WEB_ADDRESS = /(?:https?:\/\/|www\.|[A-Za-z0-9-]+\.(?:com|cn|net|org|tv)\b)/iu;

export function normalizeNiurenNote(value: string) {
  return value
    .replace(/\r\n?/gu, "\n")
    .split("\n")
    .map((line) => line.replace(/[\t ]+/gu, " ").trim())
    .join("\n")
    .replace(/\n{3,}/gu, "\n\n")
    .trim();
}

export function normalizeNiurenNoteNickname(value: string) {
  return value.replace(/\s+/gu, " ").trim();
}

export const niurenNoteSubmissionSchema = z.object({
  nickname: z.string().max(100).transform(normalizeNiurenNoteNickname).superRefine((value, context) => {
    if (!value.length) {
      context.addIssue({ code: "custom", message: "请填写一个昵称。" });
    }
    if (value.length > NIUREN_NOTE_NICKNAME_MAX_LENGTH) {
      context.addIssue({ code: "custom", message: `昵称不能超过 ${NIUREN_NOTE_NICKNAME_MAX_LENGTH} 个字符。` });
    }
    if (CONTROL_CHARACTERS.test(value) || value.includes("\n")) {
      context.addIssue({ code: "custom", message: "昵称包含无效字符。" });
    }
    if (WEB_ADDRESS.test(value)) {
      context.addIssue({ code: "custom", message: "昵称中暂不支持网址。" });
    }
  }),
  content: z.string().max(2_000).transform(normalizeNiurenNote).superRefine((value, context) => {
    if (value.length < 2) {
      context.addIssue({ code: "custom", message: "至少写下 2 个字符吧。" });
    }
    if (value.length > NIUREN_NOTE_MAX_LENGTH) {
      context.addIssue({ code: "custom", message: `内容不能超过 ${NIUREN_NOTE_MAX_LENGTH} 个字符。` });
    }
    if (CONTROL_CHARACTERS.test(value)) {
      context.addIssue({ code: "custom", message: "内容包含无效字符。" });
    }
    if (WEB_ADDRESS.test(value)) {
      context.addIssue({ code: "custom", message: "便利贴中暂不支持网址。" });
    }
  }),
}).strict();
