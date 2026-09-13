import { NextRequest, NextResponse } from "next/server";
import { MAX_AVATAR_UPLOAD_SIZE, normalizeAccountAvatar, saveAccountAvatar } from "@/lib/account-avatar-server";
import { AccountError, requireAccount } from "@/lib/account-server";
import { allowRatingWrite, ratingRequestIp, validRatingOrigin } from "@/lib/rating-security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const reply = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: { "Cache-Control": "private, no-store" } });

export async function POST(request: NextRequest) {
  if (!validRatingOrigin(request)) return reply({ error: "请求来源无效。" }, 403);
  if (!request.headers.get("content-type")?.startsWith("multipart/form-data")) return reply({ error: "请求格式无效。" }, 415);
  if (Number(request.headers.get("content-length") || 0) > MAX_AVATAR_UPLOAD_SIZE + 100_000) return reply({ error: "头像图片不能超过 5MB。" }, 413);
  try {
    const session = await requireAccount(request.headers);
    if (!allowRatingWrite(`account-avatar:${session.user.id}:${ratingRequestIp(request)}`, 10, 60 * 60_000)) {
      return reply({ error: "更换头像过于频繁，请稍后再试。" }, 429);
    }
    const formData = await request.formData();
    const file = formData.get("file");
    if (!(file instanceof File)) return reply({ error: "请选择头像图片。" }, 400);
    return reply(await saveAccountAvatar(session, await normalizeAccountAvatar(file)));
  } catch (error) {
    if (error instanceof AccountError) return reply({ error: error.message }, error.status);
    return reply({ error: "头像服务暂时不可用，请稍后重试。" }, 503);
  }
}
