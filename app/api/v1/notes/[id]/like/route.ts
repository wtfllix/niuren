import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  niurenNotesEnabled,
  NiurenNoteNotFoundError,
  setNiurenNoteLike,
} from "@/lib/niuren-note-server";
import { attachRatingCookie } from "@/lib/rating-device";
import { interactionDevice as ratingDevice } from "@/lib/interaction-device";
import { allowRatingWrite, ratingRequestIp, validRatingOrigin } from "@/lib/rating-security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const likeSchema = z.object({
  liked: z.boolean(),
}).strict();

function unavailable() {
  return NextResponse.json({ enabled: false, error: "便利贴功能尚未启用。" }, { status: 503 });
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  if (!/^\d+$/.test(id)) {
    return NextResponse.json({ error: "没有找到这张便利贴。" }, { status: 404 });
  }
  if (!niurenNotesEnabled()) return unavailable();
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
      !allowRatingWrite(`niuren-note-like-ip:${ip}`, 30, 60_000)
      || !allowRatingWrite(`niuren-note-like-device:${device.deviceHash}`, 30, 60_000)
    ) {
      return NextResponse.json({ error: "操作太频繁，请稍后再试。" }, { status: 429 });
    }

    const rawBody = await request.text();
    if (new TextEncoder().encode(rawBody).byteLength > 1_024) {
      return NextResponse.json({ error: "请求内容过大。" }, { status: 413 });
    }
    const body = likeSchema.parse(JSON.parse(rawBody));
    const result = await setNiurenNoteLike(id, device.deviceHash, body.liked);
    const response = NextResponse.json({ enabled: true, ...result });
    response.headers.set("Cache-Control", "private, no-store");
    return attachRatingCookie(response, device);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: "点赞状态无效。" }, { status: 400 });
    }
    if (error instanceof SyntaxError) {
      return NextResponse.json({ error: "请求内容不是有效 JSON。" }, { status: 400 });
    }
    if (error instanceof NiurenNoteNotFoundError) {
      return NextResponse.json({ error: error.message }, { status: 404 });
    }
    console.error("[niuren-note-like] Unexpected failure.", error);
    return NextResponse.json({ error: "点赞失败，请稍后再试。" }, { status: 503 });
  }
}
