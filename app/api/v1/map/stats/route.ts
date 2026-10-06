import { NextRequest, NextResponse } from "next/server";
import { getMapLocationStats } from "@/lib/profile-location-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(request: NextRequest) {
  const headers = { "Cache-Control": "no-store" };
  if (request.nextUrl.searchParams.size) return NextResponse.json({ error: "地区统计不接受用户查询参数。" }, { status: 400, headers });
  try { return NextResponse.json(await getMapLocationStats(), { headers }); }
  catch { return NextResponse.json({ error: "地区统计暂时不可用，请稍后重试。" }, { status: 503, headers }); }
}
