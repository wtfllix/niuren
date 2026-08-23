import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { people } from "@/lib/content";
import { getCommentAdminIdentity } from "@/lib/comment-admin";
import { commentsEnabled, getCommentsForReview, reviewComment } from "@/lib/comment-server";
import type { CommentStatus } from "@/lib/comment-types";
import { commentReviewSchema } from "@/lib/comment-validation";
import { validRatingOrigin } from "@/lib/rating-security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const validStatuses = new Set<CommentStatus>(["pending", "approved", "rejected"]);
const personNames = new Map(people.map((person) => [person.id, person.name]));

function unauthorized() {
  return NextResponse.json({ error: "没有审核权限。" }, { status: 401 });
}

export async function GET(request: NextRequest) {
  const identity = await getCommentAdminIdentity(request.headers);
  if (!identity) return unauthorized();
  if (!commentsEnabled()) {
    return NextResponse.json({ error: "留言功能尚未启用。" }, { status: 503 });
  }
  const requestedStatus = request.nextUrl.searchParams.get("status") ?? "pending";
  if (!validStatuses.has(requestedStatus as CommentStatus)) {
    return NextResponse.json({ error: "审核状态无效。" }, { status: 400 });
  }
  try {
    const comments = (await getCommentsForReview(requestedStatus as CommentStatus)).map((comment) => ({
      ...comment,
      personName: personNames.get(comment.personId) ?? "已移除的嘉宾",
    }));
    const response = NextResponse.json({ comments, reviewer: identity.email });
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch {
    return NextResponse.json({ error: "审核列表读取失败。" }, { status: 503 });
  }
}

export async function PATCH(request: NextRequest) {
  const identity = await getCommentAdminIdentity(request.headers);
  if (!identity) return unauthorized();
  if (!commentsEnabled()) {
    return NextResponse.json({ error: "留言功能尚未启用。" }, { status: 503 });
  }
  if (!validRatingOrigin(request)) {
    return NextResponse.json({ error: "请求来源无效。" }, { status: 403 });
  }
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
    return NextResponse.json({ error: "请求格式无效。" }, { status: 415 });
  }
  if (Number(request.headers.get("content-length") ?? 0) > 1_024) {
    return NextResponse.json({ error: "请求内容过大。" }, { status: 413 });
  }
  try {
    const rawBody = await request.text();
    if (new TextEncoder().encode(rawBody).byteLength > 1_024) {
      return NextResponse.json({ error: "请求内容过大。" }, { status: 413 });
    }
    const body = commentReviewSchema.parse(JSON.parse(rawBody));
    const updated = await reviewComment(body.id, body.status, identity.email);
    if (!updated) return NextResponse.json({ error: "没有找到这条留言。" }, { status: 404 });
    const response = NextResponse.json({ ok: true });
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch (error) {
    if (error instanceof z.ZodError || error instanceof SyntaxError) {
      return NextResponse.json({ error: "审核请求无效。" }, { status: 400 });
    }
    return NextResponse.json({ error: "审核操作失败。" }, { status: 503 });
  }
}
