import "server-only";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { AccountError, requireAccount } from "@/lib/account-server";
import { ratingRequestIp, validRatingOrigin } from "@/lib/rating-security";
import { COMPANION_BODY_MAX_BYTES, CompanionError } from "./config";
import { consumeCompanionLimit } from "./rate-limits";

export const companionIdSchema = z.uuid().transform((value) => value.toLowerCase());
export const companionCreateSchema = z.object({ creationKey: companionIdSchema }).strict();
export const companionHeartbeatSchema = z.object({ seq: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER) }).strict();
export const companionEndSchema = z.object({}).strict();

export const companionReply = (value: unknown, status = 200) => NextResponse.json(value, {
  status, headers: { "Cache-Control": "private, no-store", ...(status === 429 ? { "Retry-After": "60" } : {}) },
});

export function companionFailure(error: unknown) {
  if (error instanceof CompanionError) return companionReply({ error: error.message, code: error.code, ...(error.ackSeq === undefined ? {} : { ackSeq: error.ackSeq }) }, error.status);
  if (error instanceof AccountError) return companionReply({ error: error.message, code: "COMPANION_AUTH_REQUIRED" }, error.status);
  if (error instanceof z.ZodError || error instanceof SyntaxError) return companionReply({ error: "陪伴请求内容无效。", code: "COMPANION_INVALID_REQUEST" }, 400);
  return companionReply({ error: "陪伴服务暂时不可用。", code: "COMPANION_UNAVAILABLE" }, 503);
}

export async function companionWriteRequest<T>(request: NextRequest, action: "create" | "heartbeat" | "end", schema: z.ZodType<T>) {
  if (!validRatingOrigin(request)) throw new CompanionError("请求来源无效。", 403, "COMPANION_INVALID_ORIGIN");
  const session = await requireAccount(request.headers);
  if (request.nextUrl.searchParams.size) throw new CompanionError("陪伴请求不接受查询参数。");
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    throw new CompanionError("请求格式无效。", 415, "COMPANION_INVALID_CONTENT_TYPE");
  }
  if (Number(request.headers.get("content-length") || 0) > COMPANION_BODY_MAX_BYTES) {
    throw new CompanionError("请求过大。", 413, "COMPANION_BODY_TOO_LARGE");
  }
  const raw = await request.text();
  if (Buffer.byteLength(raw) > COMPANION_BODY_MAX_BYTES) throw new CompanionError("请求过大。", 413, "COMPANION_BODY_TOO_LARGE");
  const body = schema.parse(JSON.parse(raw));
  consumeCompanionLimit(action, session.user.id, ratingRequestIp(request));
  return { session, body };
}
