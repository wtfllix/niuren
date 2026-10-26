import { NextRequest, NextResponse } from "next/server";
import { accountSession } from "@/lib/account-server";
import { getMergeCalfLeaderboard, mergeCalfScoresEnabled } from "@/lib/merge-calf/score-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const reply = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: { "Cache-Control": "private, no-store" } });

export async function GET(request: NextRequest) {
  if (!mergeCalfScoresEnabled()) {
    return reply({ enabled: false, signedIn: false, accountId: null, entries: [], viewer: null, total: 0 });
  }
  try {
    const session = await accountSession(request.headers);
    const board = await getMergeCalfLeaderboard(session?.user.id);
    return reply({ enabled: true, signedIn: Boolean(session), accountId: session?.user.id ?? null, ...board });
  } catch {
    return reply({ enabled: false, signedIn: false, accountId: null, entries: [], viewer: null, total: 0, error: "排行榜暂时不可用，请稍后重试。" }, 503);
  }
}
