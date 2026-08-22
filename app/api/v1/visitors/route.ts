import { NextRequest, NextResponse } from "next/server";
import { allowRatingWrite, ratingRequestIp, validRatingOrigin } from "@/lib/rating-security";
import { attachVisitorCookie, visitorDevice } from "@/lib/visitor-device";
import { registerVisitor, visitorCounterEnabled } from "@/lib/visitor-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  if (!visitorCounterEnabled()) {
    return NextResponse.json({ enabled: false }, { status: 503 });
  }
  if (!validRatingOrigin(request)) {
    return NextResponse.json({ enabled: false, error: "请求来源无效。" }, { status: 403 });
  }
  const ip = ratingRequestIp(request);
  if (!allowRatingWrite(`visitor:${ip}`, 60)) {
    return NextResponse.json({ enabled: false, error: "请求过于频繁。" }, { status: 429 });
  }

  try {
    const device = visitorDevice(request);
    const count = await registerVisitor(device.deviceHash);
    const response = NextResponse.json({ enabled: true, count });
    response.headers.set("Cache-Control", "private, no-store");
    return attachVisitorCookie(response, device);
  } catch {
    return NextResponse.json({ enabled: false, error: "访客统计暂时不可用。" }, { status: 503 });
  }
}
