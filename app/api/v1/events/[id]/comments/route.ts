import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { commentsEnabled, CommentRateLimitError, DuplicateCommentError } from "@/lib/comment-server";
import { commentSubmissionSchema } from "@/lib/comment-validation";
import { getApprovedEventComments, submitEventComment } from "@/lib/event-comment-server";
import { attachRatingCookie } from "@/lib/rating-device";
import { interactionDevice as ratingDevice } from "@/lib/interaction-device";
import { allowRatingWrite, ratingRequestIp, validRatingOrigin } from "@/lib/rating-security";
import { timelineEvents } from "@/lib/timeline-events";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function hasEvent(eventId: string) {
  return timelineEvents.some((event) => event.id === eventId);
}

function unavailable() {
  return NextResponse.json(
    { enabled: false, comments: [], count: 0, nextCursor: null, hasMore: false, error: "留言功能尚未启用。" },
    { status: 503 },
  );
}

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!hasEvent(id)) return NextResponse.json({ error: "没有找到这个行程节点。" }, { status: 404 });
  if (!commentsEnabled()) return unavailable();
  const cursor = request.nextUrl.searchParams.get("cursor") ?? undefined;
  if (cursor && !/^\d+$/.test(cursor)) return NextResponse.json({ error: "分页参数无效。" }, { status: 400 });
  const order = request.nextUrl.searchParams.get("order") ?? "desc";
  if (order !== "asc" && order !== "desc") return NextResponse.json({ error: "排序参数无效。" }, { status: 400 });
  try {
    const result = await getApprovedEventComments(id, cursor, order);
    const response = NextResponse.json({ enabled: true, ...result });
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch {
    return NextResponse.json(
      { enabled: false, comments: [], count: 0, nextCursor: null, hasMore: false, error: "留言暂时无法读取。" },
      { status: 503 },
    );
  }
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!hasEvent(id)) return NextResponse.json({ error: "没有找到这个行程节点。" }, { status: 404 });
  if (!commentsEnabled()) return unavailable();
  if (!validRatingOrigin(request)) return NextResponse.json({ error: "请求来源无效。" }, { status: 403 });
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
    return NextResponse.json({ error: "请求格式无效。" }, { status: 415 });
  }
  if (Number(request.headers.get("content-length") ?? 0) > 1_024) {
    return NextResponse.json({ error: "请求内容过大。" }, { status: 413 });
  }
  try {
    const device = await ratingDevice(request);
    const ip = ratingRequestIp(request);
    if (
      !allowRatingWrite(`event-comment-ip:${ip}`, 10, 60 * 60 * 1_000)
      || !allowRatingWrite(`event-comment-device:${device.deviceHash}`, 10, 60 * 60 * 1_000)
    ) return NextResponse.json({ error: "提交太频繁，请稍后再试。" }, { status: 429 });

    const rawBody = await request.text();
    if (new TextEncoder().encode(rawBody).byteLength > 1_024) {
      return NextResponse.json({ error: "请求内容过大。" }, { status: 413 });
    }
    const body = commentSubmissionSchema.parse(JSON.parse(rawBody));
    const { reward } = await submitEventComment(id, device.deviceHash, body.content, device.rewardSession);
    const response = NextResponse.json(
      { enabled: true, pending: true, message: "留言已提交，审核通过后会显示在这里。", reward },
      { status: 201 },
    );
    response.headers.set("Cache-Control", "private, no-store");
    return attachRatingCookie(response, device);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: error.issues[0]?.message ?? "留言内容无效。" }, { status: 400 });
    }
    if (error instanceof SyntaxError) return NextResponse.json({ error: "请求内容不是有效 JSON。" }, { status: 400 });
    if (error instanceof CommentRateLimitError || error instanceof DuplicateCommentError) {
      return NextResponse.json({ error: error.message }, { status: 429 });
    }
    return NextResponse.json({ error: "留言提交失败，请稍后重试。" }, { status: 503 });
  }
}
