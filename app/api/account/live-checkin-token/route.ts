import { NextRequest, NextResponse } from "next/server";
import { AccountError, requireAccount } from "@/lib/account-server";
import { createOrRotateLiveCheckinToken, getLiveCheckinTokenStatus, revokeLiveCheckinToken } from "@/lib/account-live-checkin-token-server";
import { validRatingOrigin } from "@/lib/rating-security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const reply = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: { "Cache-Control": "private, no-store" } });

function failure(error: unknown) {
  if (error instanceof AccountError) return reply({ error: error.message }, error.status);
  return reply({ error: "直播联动服务暂时不可用，请稍后重试。" }, 503);
}

export async function GET(request: NextRequest) {
  try {
    const session = await requireAccount(request.headers);
    return reply({ ok: true, ...await getLiveCheckinTokenStatus(session.user.id) });
  } catch (error) { return failure(error); }
}

export async function POST(request: NextRequest) {
  if (!validRatingOrigin(request)) return reply({ error: "请求来源无效。" }, 403);
  try {
    const session = await requireAccount(request.headers);
    return reply({ ok: true, ...await createOrRotateLiveCheckinToken(session.user.id) });
  } catch (error) { return failure(error); }
}

export async function DELETE(request: NextRequest) {
  if (!validRatingOrigin(request)) return reply({ error: "请求来源无效。" }, 403);
  try {
    const session = await requireAccount(request.headers);
    await revokeLiveCheckinToken(session.user.id);
    return reply({ ok: true });
  } catch (error) { return failure(error); }
}
