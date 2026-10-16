import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { AccountError, requireAccount } from "@/lib/account-server";
import { unreadPointNotifications, acknowledgePointNotification } from "@/lib/point-notification-server";
import { validRatingOrigin } from "@/lib/rating-security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const reply = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
function failure(error: unknown) {
  if (error instanceof AccountError) return reply({ error: error.message }, error.status);
  if (error instanceof z.ZodError || error instanceof SyntaxError) return reply({ error: "通知参数无效。" }, 400);
  return reply({ error: "积分通知暂时不可用。" }, 503);
}

export async function GET(request: NextRequest) {
  try {
    const session = await requireAccount(request.headers);
    if (request.nextUrl.searchParams.size) return reply({ error: "不接受客户端参数。" }, 400);
    return reply({ notifications: await unreadPointNotifications(session.user.id) });
  } catch (error) { return failure(error); }
}

export async function POST(request: NextRequest) {
  if (!validRatingOrigin(request)) return reply({ error: "请求来源无效。" }, 403);
  if (Number(request.headers.get("content-length") || 0) > 1024) return reply({ error: "请求过大。" }, 413);
  if (!request.headers.get("content-type")?.startsWith("application/json")) return reply({ error: "请求格式无效。" }, 415);
  try {
    const session = await requireAccount(request.headers);
    if (request.nextUrl.searchParams.size) return reply({ error: "不接受客户端参数。" }, 400);
    const raw = await request.text();
    if (Buffer.byteLength(raw) > 1024) return reply({ error: "请求过大。" }, 413);
    const { id } = z.object({ id: z.string().uuid() }).strict().parse(JSON.parse(raw));
    await acknowledgePointNotification(session.user.id, id);
    return reply({ ok: true });
  } catch (error) { return failure(error); }
}
