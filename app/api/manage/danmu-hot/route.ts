import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getCommentAdminIdentity } from "@/lib/comment-admin";
import { DanmuApiError, getDanmuSessionTopMessages, getDanmuTopMessagesForDate, getDanmuWindowTopMessages } from "@/lib/danmu/client";
import { shanghaiDate, validDanmuDate, danmuDayWindows } from "@/lib/danmu/range";
import { danmuHotContentId } from "@/lib/danmu-hot-content";
import { DanmuHotItemNotFoundError, DanmuHotMergeError, danmuHotEnabled, getAdminDanmuHotItems, importDanmuDailyTopMessages, importDanmuSessionTopMessages, importDanmuWindowTopMessages, mergeDanmuHotItems, reviewDanmuHotItem } from "@/lib/danmu-hot-server";
import { DANMU_HOT_STATUSES, type DanmuHotStatus } from "@/lib/danmu-hot-types";
import { validRatingOrigin } from "@/lib/rating-security";
import { getDanmuDayWindowTopMessages } from "@/lib/danmu/client";
import { importDanmuDayWindowSnapshot } from "@/lib/danmu-hot-server";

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
  const date = request.nextUrl.searchParams.get("date") ?? undefined;
  const source = request.nextUrl.searchParams.get("source") ?? "daily";
  const offsetValue = request.nextUrl.searchParams.get("offset") ?? "0";
  if ((source !== "daily" && source !== "windows") || !/^\d{1,6}$/.test(offsetValue) || (source === "windows" && !date)) return NextResponse.json({ error: "查询参数无效。" }, { status: 400 });
  const offset = Number(offsetValue);
  if (date !== undefined && !validDanmuDate(date)) return NextResponse.json({ error: "请选择有效日期，不能晚于今天。" }, { status: 400 });
  if (!DANMU_HOT_STATUSES.includes(status as DanmuHotStatus)) return NextResponse.json({ error: "候选状态无效。" }, { status: 400 });
  if (!danmuHotEnabled()) {
    if (process.env.NODE_ENV === "development") {
      try {
        if (source === "windows") return NextResponse.json({ items: [], preview: true, hasMore: false });
        const ranking = date ? await getDanmuTopMessagesForDate(date) : await getDanmuSessionTopMessages();
        const seenDate = ranking.date ?? shanghaiDate(new Date(ranking.session!.startedAt));
        const query = request.nextUrl.searchParams.get("q")?.trim().toLocaleLowerCase() ?? "";
        const items = status === "pending" ? ranking.items.filter((item) => !query || item.content.toLocaleLowerCase().includes(query)).map((item) => ({
          id: danmuHotContentId(item.content), content: item.content, status: "pending",
          firstSeenDate: seenDate, lastSeenDate: seenDate,
          totalMessageCount: item.messageCount, activeSessionCount: 1,
          ...(date ? { dayMessageCount: item.messageCount } : {}),
          likeCount: 0, favoriteCount: 0, variants: [{ id: danmuHotContentId(item.content), content: item.content }],
        })) : [];
        return NextResponse.json({ items: items.slice(offset, offset + 100), reviewer: identity.email, preview: true, hasMore: items.length > offset + 100 });
      } catch (error) {
        console.error("[danmu-hot-manage-preview] Listener read failed.", error);
      }
    }
    return unavailable();
  }
  try {
    const items = await getAdminDanmuHotItems(status as DanmuHotStatus, request.nextUrl.searchParams.get("q") ?? "", date, source, offset);
    const response = NextResponse.json({ items: items.slice(0, 100), hasMore: items.length > 100, reviewer: identity.email });
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch {
    return NextResponse.json({ error: "候选弹幕读取失败。" }, { status: 503 });
  }
}

export async function POST(request: NextRequest) {
  const startedAt = performance.now();
  const timings: string[] = [];
  const measure = async <T,>(name: string, operation: () => Promise<T>) => {
    const start = performance.now();
    try { return await operation(); }
    finally { timings.push(`${name};dur=${(performance.now() - start).toFixed(1)}`); }
  };
  const respond = (response: NextResponse) => {
    response.headers.set("Server-Timing", [...timings, `total;dur=${(performance.now() - startedAt).toFixed(1)}`].join(", "));
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  };
  const identity = await measure("auth", () => getCommentAdminIdentity(request.headers));
  if (!identity) return respond(unauthorized());
  if (!danmuHotEnabled()) return respond(unavailable());
  if (!validRatingOrigin(request)) return respond(NextResponse.json({ error: "请求来源无效。" }, { status: 403 }));
  const date = request.nextUrl.searchParams.get("date");
  const source = request.nextUrl.searchParams.get("source") ?? "daily";
  const windowIndex = request.nextUrl.searchParams.get("window");
  const batch = request.nextUrl.searchParams.get("batch");
  if (batch !== null && (batch !== "1" || source !== "windows" || windowIndex !== null)) return respond(NextResponse.json({ error: "批量查询参数无效。" }, { status: 400 }));
  if ((source !== "daily" && source !== "windows") || (source === "windows" && !date)
    || (windowIndex !== null && (source !== "windows" || !/^\d{1,3}$/.test(windowIndex)))) return respond(NextResponse.json({ error: "查询参数无效。" }, { status: 400 }));
  if (date !== null && !validDanmuDate(date)) return respond(NextResponse.json({ error: "请选择有效日期，不能晚于今天。" }, { status: 400 }));
  try {
    if (date && source === "windows" && batch === "1") {
      const ranking = await measure("upstream", () => getDanmuDayWindowTopMessages(date));
      const daily = await measure("daily", () => getDanmuTopMessagesForDate(date));
      if (request.signal.aborted) return respond(NextResponse.json({ error: "查询已取消，未更新快照。" }, { status: 499 }));
      const result = await measure("db", () => importDanmuDayWindowSnapshot(date, daily.items, ranking.windows));
      return respond(NextResponse.json({ ok: true, ...result }));
    }
    if (date && source === "windows" && windowIndex !== null) {
      if (!danmuDayWindows(date)[Number(windowIndex)]) return respond(NextResponse.json({ error: "时段无效或尚未结束。" }, { status: 400 }));
      const ranking = await measure("upstream", () => getDanmuWindowTopMessages(date, Number(windowIndex)));
      const result = await measure("db", () => importDanmuWindowTopMessages(date, Number(windowIndex), ranking.items));
      return respond(NextResponse.json({ ok: true, imported: result.imported }));
    }
    if (date) {
      const ranking = await measure("upstream", () => getDanmuTopMessagesForDate(date));
      const result = await measure("db", () => importDanmuDailyTopMessages(date, ranking.items));
      return respond(NextResponse.json({ ok: true, date, imported: result.imported,
        ...(source === "windows" ? { windows: danmuDayWindows(date) } : {}) }));
    }
    const ranking = await measure("upstream", () => getDanmuSessionTopMessages());
    const result = await measure("db", () => importDanmuSessionTopMessages(ranking.session.startedAt, ranking.session.endedAt, ranking.items));
    return respond(NextResponse.json({ ok: true, ...result }));
  } catch (error) {
    if (error instanceof DanmuApiError && ["RATE_LIMITED", "INCOMPLETE_WINDOW", "INVALID_WINDOW"].includes(error.code)) {
      const response = respond(NextResponse.json({ error: error.message }, { status: error.status }));
      if (error.retryAfter) response.headers.set("Retry-After", error.retryAfter);
      return response;
    }
    if (error instanceof DanmuApiError && error.code === "SESSION_NOT_FOUND") {
      return respond(NextResponse.json({ error: "当前没有可导入的直播场次。" }, { status: 404 }));
    }
    console.error("[danmu-hot-manage] Import failed.", error);
    return respond(NextResponse.json({ error: date ? "所选日期的弹幕查询失败，请稍后重试。" : "本场 Top 50 导入失败。" }, { status: 503 }));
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
