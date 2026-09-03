import { DanmuApiError, getDanmuSessionTopMessages, getDanmuTopMessages } from "@/lib/danmu/client";
import { danmuRouteError, danmuRouteSuccess } from "@/lib/danmu/route";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return danmuRouteSuccess(await getDanmuSessionTopMessages(), 30);
  } catch (error) {
    const fallback = error instanceof DanmuApiError && (error.code === "SESSION_NOT_FOUND" || error.code === "UPSTREAM_UNAVAILABLE");
    if (fallback) {
      try {
        return danmuRouteSuccess(await getDanmuTopMessages(), 30);
      } catch (fallbackError) {
        return danmuRouteError(fallbackError);
      }
    }
    return danmuRouteError(error);
  }
}
