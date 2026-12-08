import { NextResponse } from "next/server";
import { videos } from "@/lib/videos";
import { getNextBeijingMondayMs, pickWeeklyVideo } from "@/lib/weekly-pick";

export const dynamic = "force-dynamic";

export function GET() {
  const now = new Date();
  const pick = pickWeeklyVideo(videos, now);
  return NextResponse.json(
    {
      pick,
      serverNowMs: now.getTime(),
      nextSwitchAtMs: getNextBeijingMondayMs(now),
    },
    {
      headers: {
        "Cache-Control": "no-store",
      },
    },
  );
}
