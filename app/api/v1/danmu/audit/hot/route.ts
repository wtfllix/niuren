import type { NextRequest } from "next/server";
import { fetchAuditHot } from "@/lib/danmu/audit-client";
import { auditJson, auditUpstreamFailure, parseAuditHotParams, requireAuditSession } from "@/lib/danmu/audit-server";

export async function GET(request: NextRequest) {
  const unauthorized = requireAuditSession(request);
  if (unauthorized) return unauthorized;
  const params = parseAuditHotParams(request.nextUrl.searchParams);
  if (!params) return auditJson({ error: "监控参数无效。" }, 400);

  try {
    return auditJson(await fetchAuditHot(params.window, params.threshold, params.limit));
  } catch (error) {
    return auditUpstreamFailure(error);
  }
}
