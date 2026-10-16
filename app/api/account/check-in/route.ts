import { NextRequest, NextResponse } from "next/server";
import { checkInUser, getUserCheckinStats } from "@/lib/account-checkin-server";
import { AccountError, requireAccount } from "@/lib/account-server";
import { validRatingOrigin } from "@/lib/rating-security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const reply = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: { "Cache-Control": "private, no-store" } });

function failure(error: unknown) {
  if (error instanceof AccountError) return reply({ error: error.message }, error.status);
  if (error instanceof SyntaxError) return reply({ error: "请求内容无效。" }, 400);
  return reply({ error: "打卡服务暂时不可用，请稍后重试。" }, 503);
}

export async function GET(request: NextRequest) {
  try {
    const session = await requireAccount(request.headers);
    if (request.nextUrl.searchParams.size) return reply({ error: "打卡不接受客户端参数。" }, 400);
    return reply({ ok: true, checkin: await getUserCheckinStats(session.user.id) });
  } catch (error) { return failure(error); }
}

export async function POST(request: NextRequest) {
  if (!validRatingOrigin(request)) return reply({ error: "请求来源无效。" }, 403);
  if (Number(request.headers.get("content-length") || 0) > 2048) return reply({ error: "请求过大。" }, 413);
  try {
    const session = await requireAccount(request.headers);
    if (request.nextUrl.searchParams.size) return reply({ error: "打卡不接受客户端参数。" }, 400);
    const raw = await request.text();
    if (Buffer.byteLength(raw) > 2048) return reply({ error: "请求过大。" }, 413);
    if (raw) {
      if (!request.headers.get("content-type")?.startsWith("application/json")) return reply({ error: "请求格式无效。" }, 415);
      const body: unknown = JSON.parse(raw);
      if (!body || typeof body !== "object" || Array.isArray(body) || Object.keys(body).length) {
        return reply({ error: "打卡不接受客户端参数。" }, 400);
      }
    }
    return reply({ ok: true, ...await checkInUser(session.user.id, { session }) });
  } catch (error) { return failure(error); }
}
