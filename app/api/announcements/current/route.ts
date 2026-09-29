import { NextRequest, NextResponse } from "next/server";
import { accountSession } from "@/lib/account-server";
import { AnnouncementError, getCurrentAnnouncementForUser } from "@/lib/announcement-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store", Vary: "Cookie" };

export async function GET(request: NextRequest) {
  try {
    const session = await accountSession(request.headers);
    if (!session) return NextResponse.json({ announcement: null }, { headers });
    const announcement = await getCurrentAnnouncementForUser(session.user.id);
    return NextResponse.json({ announcement: announcement ? {
      id: announcement.id,
      title: announcement.title,
      content: announcement.content,
      imageUrl: announcement.imageUrl,
      imageAlt: announcement.imageAlt,
      version: announcement.version,
      requireAcknowledgement: announcement.requireAcknowledgement,
    } : null }, { headers });
  } catch (error) {
    const status = error instanceof AnnouncementError ? error.status : 503;
    return NextResponse.json({ error: "公告暂时无法读取。" }, { status, headers });
  }
}
