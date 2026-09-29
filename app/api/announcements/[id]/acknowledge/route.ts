import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { AccountError, requireAccount } from "@/lib/account-server";
import { acknowledgeAnnouncement, AnnouncementError } from "@/lib/announcement-server";
import { validRatingOrigin } from "@/lib/rating-security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store", Vary: "Cookie" };
const bodySchema = z.object({ version: z.number().int().positive() }).strict();

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!validRatingOrigin(request)) return NextResponse.json({ error: "请求来源无效。" }, { status: 403, headers });
  if (!request.headers.get("content-type")?.startsWith("application/json")) return NextResponse.json({ error: "请求格式无效。" }, { status: 415, headers });
  try {
    const session = await requireAccount(request.headers);
    if (Number(request.headers.get("content-length") || 0) > 256) return NextResponse.json({ error: "请求过大。" }, { status: 413, headers });
    const raw = await request.text();
    if (Buffer.byteLength(raw) > 256) return NextResponse.json({ error: "请求过大。" }, { status: 413, headers });
    const body = bodySchema.parse(JSON.parse(raw));
    const id = z.string().uuid().parse((await params).id);
    return NextResponse.json(await acknowledgeAnnouncement(session.user.id, id, body.version), { headers });
  } catch (error) {
    if (error instanceof AccountError || error instanceof AnnouncementError) {
      return NextResponse.json({ error: error.message }, { status: error.status, headers });
    }
    if (error instanceof z.ZodError || error instanceof SyntaxError) return NextResponse.json({ error: "请求内容无效。" }, { status: 400, headers });
    return NextResponse.json({ error: "公告确认失败，请稍后重试。" }, { status: 503, headers });
  }
}
