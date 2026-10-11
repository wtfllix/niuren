import { NextRequest } from "next/server";
import { accountSession } from "@/lib/account-server";
import { companionUserStats } from "@/lib/companion/server";
import { companionFailure, companionReply } from "@/lib/companion/http";
import { CompanionError } from "@/lib/companion/config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    if (request.nextUrl.searchParams.size) throw new CompanionError("陪伴统计不接受查询参数。");
    return companionReply(await companionUserStats(await accountSession(request.headers)));
  } catch (error) { return companionFailure(error); }
}
