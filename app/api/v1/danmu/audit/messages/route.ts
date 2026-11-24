import type { NextRequest } from "next/server";
import { auditJson, auditOriginAllowed, auditRateLimit, auditReadJson, queryAuditHistory, requireAuditSession } from "@/lib/danmu/audit-server";

export async function POST(request: NextRequest) {
  const unauthorized = requireAuditSession(request);
  if (unauthorized) return unauthorized;
  if (!auditOriginAllowed(request)) return auditJson({ error: "请求来源无效。" }, 403);
  const limited = auditRateLimit(request, "history");
  if (limited) return limited;

  const body = await auditReadJson(request, 64 * 1024);
  if (!("value" in body)) return body;
  return queryAuditHistory(body.value);
}
