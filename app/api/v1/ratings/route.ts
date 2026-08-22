import { NextResponse } from "next/server";
import { people } from "@/lib/content";
import { getAllRatingSummaries, ratingsEnabled } from "@/lib/rating-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  if (!ratingsEnabled()) {
    return NextResponse.json({ enabled: false, ratings: [] }, { status: 503 });
  }
  try {
    const ratings = await getAllRatingSummaries(people.map((person) => person.id));
    const response = NextResponse.json({ enabled: true, ratings });
    response.headers.set("Cache-Control", "public, s-maxage=30, stale-while-revalidate=60");
    return response;
  } catch {
    return NextResponse.json({ enabled: false, ratings: [] }, { status: 503 });
  }
}
