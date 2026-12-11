import { NextResponse } from "next/server";
import { databaseConfigured, getDatabasePool } from "@/lib/database";
import { isLocalSameOriginRequest } from "@/lib/maintenance-security";
import { allTimelineEvents } from "@/lib/timeline-events";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  if (!isLocalSameOriginRequest(request)) return NextResponse.json({ error: "此接口仅允许本机开发环境访问。" }, { status: 404 });
  const id = new URL(request.url).searchParams.get("id") ?? "";
  if (!allTimelineEvents.some((event) => event.id === id)) return NextResponse.json({ error: "没有找到这个行程。" }, { status: 404 });
  if (!databaseConfigured()) {
    return NextResponse.json({
      ok: true,
      databaseAvailable: false,
      comments: null,
      ratings: null,
      honors: null,
      message: "本地数据库未配置，无法读取留言、评分和荣誉影响。",
    });
  }

  try {
    const pool = getDatabasePool()!;
    const [comments, ratings, honors] = await Promise.all([
      pool.query<{ count: string | number }>("SELECT COUNT(*) AS count FROM event_comments WHERE event_id=$1", [id]),
      pool.query<{ count: string | number }>("SELECT COUNT(*) AS count FROM event_ratings WHERE event_id=$1", [id]),
      pool.query<{ count: string | number }>("SELECT COUNT(*) AS count FROM user_honors WHERE honor_id=$1", [id]),
    ]);
    return NextResponse.json({
      ok: true,
      databaseAvailable: true,
      comments: Number(comments.rows[0]?.count ?? 0),
      ratings: Number(ratings.rows[0]?.count ?? 0),
      honors: Number(honors.rows[0]?.count ?? 0),
    });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "读取行程影响失败。" }, { status: 503 });
  }
}
