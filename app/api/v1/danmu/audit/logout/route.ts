import type { NextRequest } from "next/server";
import { setAuditSession } from "@/lib/danmu/audit-auth";
import { auditJson, auditOriginAllowed } from "@/lib/danmu/audit-server";

export function POST(request: NextRequest) {
  if (!auditOriginAllowed(request)) return auditJson({ error: "请求来源无效。" }, 403);
  return setAuditSession(auditJson({ ok: true }), false);
}
