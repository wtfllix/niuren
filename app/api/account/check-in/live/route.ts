import { NextRequest, NextResponse } from "next/server";
import { checkInUser } from "@/lib/account-checkin-server";
import { resolveLiveCheckinToken, validLiveCheckinTokenFormat } from "@/lib/account-live-checkin-token-server";
import { AccountError } from "@/lib/account-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const reply = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: { "Cache-Control": "private, no-store" } });

export async function POST(request: NextRequest) {
  const authorization = request.headers.get("authorization");
  const match = authorization?.match(/^Bearer (\S+)$/);
  if (!match || !validLiveCheckinTokenFormat(match[1])) return reply({ error: "直播联动码无效。" }, 401);
  try {
    const userId = await resolveLiveCheckinToken(match[1]);
    if (!userId) return reply({ error: "直播联动码无效。" }, 401);
    if (request.nextUrl.searchParams.size) return reply({ error: "打卡不接受客户端参数。" }, 400);
    if (Number(request.headers.get("content-length") || 0) > 2048) return reply({ error: "请求过大。" }, 413);
    const raw = await request.text();
    if (Buffer.byteLength(raw) > 2048) return reply({ error: "请求过大。" }, 413);
    if (raw) {
      if (!request.headers.get("content-type")?.startsWith("application/json")) return reply({ error: "请求格式无效。" }, 415);
      let body: unknown;
      try { body = JSON.parse(raw); } catch { return reply({ error: "请求内容无效。" }, 400); }
      if (!body || typeof body !== "object" || Array.isArray(body) || Object.keys(body).length) return reply({ error: "打卡不接受客户端参数。" }, 400);
    }
    return reply({ ok: true, ...await checkInUser(userId, { source: "live", liveToken: match[1] }) });
  } catch (error) {
    if (error instanceof AccountError) return reply({ error: error.message }, error.status);
    return reply({ error: "打卡服务暂时不可用，请稍后重试。" }, 503);
  }
}
