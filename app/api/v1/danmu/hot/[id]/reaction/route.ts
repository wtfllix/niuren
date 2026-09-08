import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { DanmuHotItemNotFoundError, danmuHotEnabled, setDanmuHotReaction } from "@/lib/danmu-hot-server";
import { attachRatingCookie } from "@/lib/rating-device";
import { interactionDevice as ratingDevice } from "@/lib/interaction-device";
import { allowRatingWrite, ratingRequestIp, validRatingOrigin } from "@/lib/rating-security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const schema = z.object({ reaction: z.enum(["like", "favorite"]), active: z.boolean() }).strict();

export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[a-f0-9]{64}$/.test(id)) return NextResponse.json({ error: "弹幕编号无效。" }, { status: 404 });
  if (!danmuHotEnabled()) return NextResponse.json({ error: "弹幕热榜尚未启用。" }, { status: 503 });
  if (!validRatingOrigin(request)) return NextResponse.json({ error: "请求来源无效。" }, { status: 403 });
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) return NextResponse.json({ error: "请求格式无效。" }, { status: 415 });
  if (Number(request.headers.get("content-length") ?? 0) > 1_024) return NextResponse.json({ error: "请求内容过大。" }, { status: 413 });
  try {
    const device = await ratingDevice(request);
    const ip = ratingRequestIp(request);
    if (!allowRatingWrite(`danmu-hot-ip:${ip}`, 40, 60_000) || !allowRatingWrite(`danmu-hot-device:${device.deviceHash}`, 40, 60_000)) {
      return NextResponse.json({ error: "操作太频繁，请稍后再试。" }, { status: 429 });
    }
    const rawBody = await request.text();
    if (new TextEncoder().encode(rawBody).byteLength > 1_024) return NextResponse.json({ error: "请求内容过大。" }, { status: 413 });
    const body = schema.parse(JSON.parse(rawBody));
    const result = await setDanmuHotReaction(id, device.deviceHash, body.reaction, body.active);
    const response = NextResponse.json({ enabled: true, ...result });
    response.headers.set("Cache-Control", "private, no-store");
    return attachRatingCookie(response, device);
  } catch (error) {
    if (error instanceof z.ZodError || error instanceof SyntaxError) return NextResponse.json({ error: "互动状态无效。" }, { status: 400 });
    if (error instanceof DanmuHotItemNotFoundError) return NextResponse.json({ error: error.message }, { status: 404 });
    console.error("[danmu-hot-reaction] Write failed.", error);
    return NextResponse.json({ error: "操作失败，请稍后再试。" }, { status: 503 });
  }
}
