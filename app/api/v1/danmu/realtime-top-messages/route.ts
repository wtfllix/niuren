import { getDanmuRealtimeTopMessages } from "@/lib/danmu/client";
import { danmuRouteError, danmuRouteSuccess } from "@/lib/danmu/route";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return danmuRouteSuccess(await getDanmuRealtimeTopMessages(), 10);
  } catch (error) {
    return danmuRouteError(error);
  }
}
