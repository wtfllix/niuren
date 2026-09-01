import { getDanmuCounts } from "@/lib/danmu/client";
import { parseDanmuScope } from "@/lib/danmu/range";
import { danmuRouteError, danmuRouteSuccess } from "@/lib/danmu/route";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const scope = parseDanmuScope(new URL(request.url).searchParams.get("scope"));
    return danmuRouteSuccess(await getDanmuCounts(scope), scope === "day" || scope === "session" ? 15 : 60);
  } catch (error) {
    return danmuRouteError(error);
  }
}
