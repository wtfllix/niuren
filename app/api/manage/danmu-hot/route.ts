import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getCommentAdminIdentity } from "@/lib/comment-admin";
import { DanmuApiError, getDanmuSessionTopMessages } from "@/lib/danmu/client";
import { shanghaiDate } from "@/lib/danmu/range";
import { danmuHotContentId } from "@/lib/danmu-hot-content";
import { DanmuHotItemNotFoundError, DanmuHotMergeError, danmuHotEnabled, getAdminDanmuHotItems, importDanmuSessionTopMessages, mergeDanmuHotItems, reviewDanmuHotItem } from "@/lib/danmu-hot-server";
import { DANMU_HOT_STATUSES, type DanmuHotStatus } from "@/lib/danmu-hot-types";
import { validRatingOrigin } from "@/lib/rating-security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const itemId = z.string().regex(/^[a-f0-9]{64}$/);
const updateSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("review"), id: itemId, status: z.enum(DANMU_HOT_STATUSES), displayContent: z.string().trim().min(1).max(1_000) }).strict(),
  z.object({ action: z.literal("merge"), sourceId: itemId, targetId: itemId }).strict(),
]);

function unauthorized() { return NextResponse.json({ error: "没有管理权限。" }, { status: 401 }); }
function unavailable() { return NextResponse.json({ error: "弹幕热榜尚未启用。" }, { status: 503 }); }

export async function GET(request: NextRequest) {
  const identity = await getCommentAdminIdentity(request.headers);
  if (!identity) return unauthorized();
  const status = request.nextUrl.searchParams.get("status") ?? "pending";
  if (!DANMU_HOT_STATUSES.includes(status as DanmuHotStatus)) return NextResponse.json({ error: "候选状态无效。" }, { status: 400 });
  if (!danmuHotEnabled()) {
    if (process.env.NODE_ENV === "development") {
      try {
        const ranking = await getDanmuSessionTopMessages();
        const seenDate = shanghaiDate(new Date(ranking.session.startedAt));
        const query = request.nextUrl.searchParams.get("q")?.trim().toLocaleLowerCase() ?? "";
        const items = status === "pending" ? ranking.items.filter((item) => !query || item.content.toLocaleLowerCase().includes(query)).map((item) => ({
          id: danmuHotContentId(item.content), content: item.content, status: "pending",
          firstSeenDate: seenDate, lastSeenDate: seenDate,
          totalMessageCount: item.messageCount, activeSessionCount: 1,
          likeCount: 0, favoriteCount: 0, variants: [{ id: danmuHotContentId(item.content), content: item.content }],
        })) : [];
        return NextResponse.json({ items, reviewer: identity.email, preview: true });
      } catch (error) {
        console.error("[danmu-hot-manage-preview] Listener read failed.", error);
      }
    }
    return unavailable();
  }
  try {
    const items = await getAdminDanmuHotItems(status as DanmuHotStatus, request.nextUrl.searchParams.get("q") ?? "");
    const response = NextResponse.json({ items, reviewer: identity.email });
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch {
    return NextResponse.json({ error: "候选弹幕读取失败。" }, { status: 503 });
  }
}

export async function POST(request: NextRequest) {
  const identity = await getCommentAdminIdentity(request.headers);
  if (!identity) return unauthorized();
  if (!danmuHotEnabled()) return unavailable();
  if (!validRatingOrigin(request)) return NextResponse.json({ error: "请求来源无效。" }, { status: 403 });
  try {
    const ranking = await getDanmuSessionTopMessages();
    const result = await importDanmuSessionTopMessages(ranking.session.startedAt, ranking.session.endedAt, ranking.items);
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    if (error instanceof DanmuApiError && error.code === "SESSION_NOT_FOUND") {
      return NextResponse.json({ error: "当前没有可导入的直播场次。" }, { status: 404 });
    }
    console.error("[danmu-hot-manage] Import failed.", error);
    return NextResponse.json({ error: "本场 Top 50 导入失败。" }, { status: 503 });
  }
}

export async function PATCH(request: NextRequest) {
  const identity = await getCommentAdminIdentity(request.headers);
  if (!identity) return unauthorized();
  if (!danmuHotEnabled()) return unavailable();
  if (!validRatingOrigin(request)) return NextResponse.json({ error: "请求来源无效。" }, { status: 403 });
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) return NextResponse.json({ error: "请求格式无效。" }, { status: 415 });
  if (Number(request.headers.get("content-length") ?? 0) > 4_096) return NextResponse.json({ error: "请求内容过大。" }, { status: 413 });
  try {
    const rawBody = await request.text();
    if (new TextEncoder().encode(rawBody).byteLength > 4_096) return NextResponse.json({ error: "请求内容过大。" }, { status: 413 });
    const body = updateSchema.parse(JSON.parse(rawBody));
    if (body.action === "merge") await mergeDanmuHotItems(body.sourceId, body.targetId, identity.email);
    else await reviewDanmuHotItem(body.id, body.status, body.displayContent, identity.email);
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof z.ZodError || error instanceof SyntaxError || error instanceof DanmuHotMergeError) return NextResponse.json({ error: error instanceof Error ? error.message : "管理请求无效。" }, { status: 400 });
    if (error instanceof DanmuHotItemNotFoundError) return NextResponse.json({ error: error.message }, { status: 404 });
    console.error("[danmu-hot-manage] Update failed.", error);
    return NextResponse.json({ error: "候选弹幕更新失败。" }, { status: 503 });
  }
}
