import "server-only";
import { z } from "zod";
import type { NextRequest } from "next/server";
import { requireAccount } from "@/lib/account-server";
import { getCommentAdminIdentity } from "@/lib/comment-admin";
import { validRatingOrigin, ratingRequestIp } from "@/lib/rating-security";
import { CompanionError } from "@/lib/companion/config";
import { consumeCompanionLimit } from "@/lib/companion/rate-limits";
import { companionSlug } from "./schema";
export const storeActionSchema = z.object({ companionId: companionSlug }).strict();
export async function storeWriteRequest(request: NextRequest) {
  const session = await requireAccount(request.headers);
  const body = storeActionSchema.parse(await storeJsonBody(request, 1024));
  consumeCompanionLimit("create", session.user.id, ratingRequestIp(request));
  return { session, body };
}
export function assertStoreOrigin(request: NextRequest) {
  if (!validRatingOrigin(request)) throw new CompanionError("请求来源无效。", 403);
}
export async function storeJsonBody(request: NextRequest, limit = 64 * 1024) {
  assertStoreOrigin(request);
  if (request.headers.get("content-type")?.split(";")[0] !== "application/json") throw new CompanionError("请求格式无效。", 415);
  const raw = await request.text();
  if (Buffer.byteLength(raw) > limit) throw new CompanionError("请求过大。", 413);
  return JSON.parse(raw);
}
export async function requireStoreAdmin(request: NextRequest) {
  const admin = await getCommentAdminIdentity(request.headers);
  if (!admin) throw new CompanionError("没有管理权限。", 403);
  return admin;
}
