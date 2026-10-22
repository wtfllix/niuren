import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { eventRatingsEnabled, getEventRatingSummary, saveEventRating } from "@/lib/event-rating-server";
import { attachRatingCookie } from "@/lib/rating-device";
import { interactionDevice as ratingDevice } from "@/lib/interaction-device";
import { allowRatingWrite, ratingRequestIp, validRatingOrigin } from "@/lib/rating-security";
import { timelineEvents } from "@/lib/timeline-events";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ratingSchema = z.object({ score: z.number().int().min(1).max(5) }).strict();

function hasEvent(eventId: string) {
  return timelineEvents.some((event) => event.id === eventId);
}

function unavailable() {
  return NextResponse.json({ enabled: false, error: "行程评分尚未启用。" }, { status: 503 });
}

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!hasEvent(id)) return NextResponse.json({ error: "没有找到这个行程节点。" }, { status: 404 });
  if (!eventRatingsEnabled()) return unavailable();
  try {
    const device = await ratingDevice(request);
    const rating = await getEventRatingSummary(id, device.deviceHash);
    const response = NextResponse.json({ enabled: true, rating });
    response.headers.set("Cache-Control", "private, no-store");
    return attachRatingCookie(response, device);
  } catch {
    return NextResponse.json({ enabled: false, error: "行程评分暂时不可用。" }, { status: 503 });
  }
}

export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!hasEvent(id)) return NextResponse.json({ error: "没有找到这个行程节点。" }, { status: 404 });
  if (!eventRatingsEnabled()) return unavailable();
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
      !allowRatingWrite(`event-rating-ip:${ip}`)
      || !allowRatingWrite(`event-rating-device:${device.deviceHash}`, 30)
    ) return NextResponse.json({ error: "操作太频繁，请稍后再试。" }, { status: 429 });

    const rawBody = await request.text();
    if (new TextEncoder().encode(rawBody).byteLength > 1_024) {
      return NextResponse.json({ error: "请求内容过大。" }, { status: 413 });
    }
    const body = ratingSchema.parse(JSON.parse(rawBody));
    const { reward, unlockedHonor, ...rating } = await saveEventRating(id, device.deviceHash, body.score, device.rewardSession);
    const response = NextResponse.json({ enabled: true, rating, reward, unlockedHonor });
    response.headers.set("Cache-Control", "private, no-store");
    return attachRatingCookie(response, device);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: "行程评分必须是 1 到 5 颗星。" }, { status: 400 });
    }
    if (error instanceof SyntaxError) return NextResponse.json({ error: "请求内容不是有效 JSON。" }, { status: 400 });
    return NextResponse.json({ error: "行程评分保存失败，请稍后重试。" }, { status: 503 });
  }
}
