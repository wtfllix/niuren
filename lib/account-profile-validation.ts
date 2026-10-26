import { z } from "zod";

const CONTROL_CHARACTERS = /[\u0000-\u001F\u007F-\u009F]/u;
// Keep U+200D available for joined emoji while rejecting invisible formatting controls.
const INVISIBLE_FORMAT_CHARACTERS = /[\u00AD\u061C\u200B\u200C\u200E\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/u;

export function normalizeAccountDisplayName(value: string) {
  return value.replace(/\s+/gu, " ").trim();
}

export function fallbackAccountName(publicNumber: number) {
  return `小牛崽${String(publicNumber).slice(-3)}`;
}

export function accountDisplayName(name: string | null | undefined, publicNumber: number) {
  return name?.trim() || fallbackAccountName(publicNumber);
}

export const accountDisplayNameSchema = z.string({ error: "昵称必须是文本。" })
  .max(100, { error: "昵称长度需为 2～16 个字符。" })
  .superRefine((value, context) => {
    if (CONTROL_CHARACTERS.test(value) || INVISIBLE_FORMAT_CHARACTERS.test(value)) {
      context.addIssue({ code: "custom", message: "昵称包含不支持的字符。" });
    }
  })
  .transform(normalizeAccountDisplayName)
  .superRefine((value, context) => {
    const length = Array.from(value).length;
    if (length < 2 || length > 16) {
      context.addIssue({ code: "custom", message: "昵称长度需为 2～16 个字符。" });
    }
  });
