import { getCommentAdminIdentity } from "@/lib/comment-admin";
import { getDanmuStudioBootstrap } from "@/lib/danmu/studio-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  if (!await getCommentAdminIdentity(request.headers)) {
    return Response.json(
      { error: { code: "UNAUTHORIZED", message: "没有主播工作台权限" } },
      { status: 401, headers: { "Cache-Control": "private, no-store" } },
    );
  }
  try {
    return Response.json(await getDanmuStudioBootstrap(), {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch {
    return Response.json(
      { error: { code: "STUDIO_BOOTSTRAP_UNAVAILABLE", message: "工作台基础信息暂时不可用" } },
      { status: 503, headers: { "Cache-Control": "private, no-store" } },
    );
  }
}
