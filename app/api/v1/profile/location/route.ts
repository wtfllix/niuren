import { NextRequest, NextResponse } from "next/server";
import { AccountError, requireAccount } from "@/lib/account-server";
import { getMyLocation, saveMyLocation } from "@/lib/profile-location-server";
import { validRatingOrigin } from "@/lib/rating-security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const reply = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
function failure(error: unknown) {
  if (error instanceof AccountError) return reply({ error: error.message }, error.status);
  if (error instanceof SyntaxError) return reply({ error: "请求内容无效。" }, 400);
  return reply({ error: "位置服务暂时不可用，请稍后重试。" }, 503);
}
export async function GET(request: NextRequest) {
  try {
    const session = await requireAccount(request.headers);
    if (request.nextUrl.searchParams.size) return reply({ error: "位置查询不接受客户端参数。" }, 400);
    return reply(await getMyLocation(session.user.id));
  } catch (error) { return failure(error); }
}
export async function PUT(request: NextRequest) {
  if (!validRatingOrigin(request)) return reply({ error: "请求来源无效。" }, 403);
  if (!request.headers.get("content-type")?.startsWith("application/json")) return reply({ error: "请求格式无效。" }, 415);
  if (Number(request.headers.get("content-length") || 0) > 2048) return reply({ error: "请求过大。" }, 413);
  try {
    const session = await requireAccount(request.headers);
    if (request.nextUrl.searchParams.size) return reply({ error: "位置保存不接受客户端参数。" }, 400);
    const raw = await request.text();
    if (Buffer.byteLength(raw) > 2048) return reply({ error: "请求过大。" }, 413);
    return reply(await saveMyLocation(session, JSON.parse(raw)));
  } catch (error) { return failure(error); }
}
