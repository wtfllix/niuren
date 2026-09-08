import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { people } from "@/lib/content";
import {
  commentsEnabled,
  CommentRateLimitError,
  DuplicateCommentError,
  getApprovedComments,
  submitComment,
} from "@/lib/comment-server";
import { commentSubmissionSchema } from "@/lib/comment-validation";
import { attachRatingCookie } from "@/lib/rating-device";
import { interactionDevice as ratingDevice } from "@/lib/interaction-device";
import { allowRatingWrite, ratingRequestIp, validRatingOrigin } from "@/lib/rating-security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function hasPerson(personId: string) {
  return people.some((person) => person.id === personId);
}

function unavailable() {
  return NextResponse.json(
    {
      enabled: false,
      comments: [],
      count: 0,
      nextCursor: null,
      hasMore: false,
      error: "留言功能尚未启用。",
    },
    { status: 503 },
  );
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  if (!hasPerson(id)) return NextResponse.json({ error: "没有找到这位嘉宾。" }, { status: 404 });
  if (!commentsEnabled()) return unavailable();
  const cursor = request.nextUrl.searchParams.get("cursor") ?? undefined;
  if (cursor && !/^\d+$/.test(cursor)) {
    return NextResponse.json({ error: "分页参数无效。" }, { status: 400 });
  }
  try {
    const result = await getApprovedComments(id, cursor);
    const response = NextResponse.json({ enabled: true, ...result });
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch {
    return NextResponse.json(
      {
        enabled: false,
        comments: [],
        count: 0,
        nextCursor: null,
        hasMore: false,
        error: "留言暂时无法读取。",
      },
      { status: 503 },
    );
  }
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  if (!hasPerson(id)) return NextResponse.json({ error: "没有找到这位嘉宾。" }, { status: 404 });
  if (!commentsEnabled()) return unavailable();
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
    const device = await ratingDevice(request);
    const ip = ratingRequestIp(request);
    if (
      !allowRatingWrite(`comment-ip:${ip}`, 10, 60 * 60 * 1_000)
      || !allowRatingWrite(`comment-device:${device.deviceHash}`, 10, 60 * 60 * 1_000)
    ) {
      return NextResponse.json({ error: "提交太频繁，请稍后再试。" }, { status: 429 });
    }
    const rawBody = await request.text();
    if (new TextEncoder().encode(rawBody).byteLength > 1_024) {
      return NextResponse.json({ error: "请求内容过大。" }, { status: 413 });
    }
    const body = commentSubmissionSchema.parse(JSON.parse(rawBody));
    await submitComment(id, device.deviceHash, body.content);
    const response = NextResponse.json(
      { enabled: true, pending: true, message: "留言已提交，审核通过后会显示在这里。" },
      { status: 201 },
    );
    response.headers.set("Cache-Control", "private, no-store");
    return attachRatingCookie(response, device);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: error.issues[0]?.message ?? "留言内容无效。" }, { status: 400 });
    }
    if (error instanceof SyntaxError) {
      return NextResponse.json({ error: "请求内容不是有效 JSON。" }, { status: 400 });
    }
    if (error instanceof CommentRateLimitError || error instanceof DuplicateCommentError) {
      return NextResponse.json({ error: error.message }, { status: 429 });
    }
    return NextResponse.json({ error: "留言提交失败，请稍后重试。" }, { status: 503 });
  }
}
