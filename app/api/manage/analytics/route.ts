import { NextRequest, NextResponse } from "next/server";
import { getCommentAdminIdentity } from "@/lib/comment-admin";
import { buildAnalyticsPayload } from "@/lib/analytics/cards";
import { AnalyticsUnavailableError, readAnalyticsSnapshot, readCompanionLive } from "@/lib/analytics/queries";
import { ANALYTICS_TIME_ZONE, parseAnalyticsRange, shanghaiToday } from "@/lib/analytics/time";
import { cacheAnalyticsPayload, cachedAnalyticsPayload } from "@/lib/analytics/cache";
import type { AnalyticsLivePayload, AnalyticsPayload } from "@/lib/analytics/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const headers = {
  "Cache-Control": "private, no-store",
  Vary: "Cookie",
};

function failure(error: unknown) {
  if (error instanceof AnalyticsUnavailableError) {
    return NextResponse.json({ error: "运营统计暂时不可用。" }, { status: 503, headers });
  }
  return NextResponse.json({ error: "运营统计读取失败，请稍后重试。" }, { status: 503, headers });
}

export async function GET(request: NextRequest) {
  if (!await getCommentAdminIdentity(request.headers)) {
    return NextResponse.json({ error: "没有管理权限。" }, { status: 401, headers });
  }
  const rangeKey = parseAnalyticsRange(request.nextUrl.searchParams.get("range"));
  const live = request.nextUrl.searchParams.get("scope") === "live";
  const fresh = request.nextUrl.searchParams.get("fresh") === "1";
  const cacheKey = `${rangeKey}:${shanghaiToday()}`;
  try {
    if (live) {
      const result = await readCompanionLive();
      const payload: AnalyticsLivePayload = {
        generatedAt: new Date().toISOString(),
        timezone: ANALYTICS_TIME_ZONE,
        range: rangeKey,
        authority: {
          status: result.authority.status,
          observedAt: result.authority.observedAt,
          validUntil: result.authority.validUntil,
        },
        current: result.current,
        eligibleKpi: result.current.eligibleUsers,
        warnings: result.warnings,
      };
      return NextResponse.json(payload, { headers });
    }
    if (!fresh) {
      const cached = cachedAnalyticsPayload(cacheKey);
      if (cached) return NextResponse.json(cached, { headers: { ...headers, "X-Analytics-Cache": "hit" } });
    }
    const snapshot = await readAnalyticsSnapshot(rangeKey);
    const payload: AnalyticsPayload = buildAnalyticsPayload(snapshot);
    cacheAnalyticsPayload(cacheKey, payload);
    return NextResponse.json(payload, { headers: { ...headers, "X-Analytics-Cache": fresh ? "refresh" : "miss" } });
  } catch (error) {
    return failure(error);
  }
}
