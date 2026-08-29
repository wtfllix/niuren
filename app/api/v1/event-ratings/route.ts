import { NextResponse } from "next/server";
import { eventRatingsEnabled, getAllEventRatingSummaries } from "@/lib/event-rating-server";
import { timelineEvents } from "@/lib/timeline-events";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  if (!eventRatingsEnabled()) {
    return NextResponse.json({ enabled: false, ratings: [] }, { status: 503 });
  }
  try {
    const ratings = await getAllEventRatingSummaries(timelineEvents.map((event) => event.id));
    const response = NextResponse.json({ enabled: true, ratings });
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch {
    return NextResponse.json({ enabled: false, ratings: [] }, { status: 503 });
  }
}
