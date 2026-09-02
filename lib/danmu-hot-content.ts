import { createHash } from "node:crypto";

export function normalizeDanmuHotContent(content: string) {
  return content.normalize("NFKC").trim().replace(/\s+/gu, " ");
}

export function danmuHotContentId(content: string) {
  return createHash("sha256").update(normalizeDanmuHotContent(content)).digest("hex");
}
