import { getDanmuTopMessages } from "@/lib/danmu/client";
import { danmuRouteError, danmuRouteSuccess } from "@/lib/danmu/route";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return danmuRouteSuccess(await getDanmuTopMessages(), 30);
  } catch (error) {
    return danmuRouteError(error);
  }
}
