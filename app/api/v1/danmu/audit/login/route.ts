import type { NextRequest } from "next/server";
import { z } from "zod";
import { AUDIT_PASSWORD_MAX, auditAuthConfigured, auditPasswordMatches, setAuditSession } from "@/lib/danmu/audit-auth";
import { auditJson, auditOriginAllowed, auditRateLimit, auditReadJson } from "@/lib/danmu/audit-server";

const loginInput = z.strictObject({ password: z.string().min(1).max(AUDIT_PASSWORD_MAX) });

export async function POST(request: NextRequest) {
  if (!auditOriginAllowed(request)) return auditJson({ error: "请求来源无效。" }, 403);
  if (!auditAuthConfigured()) return auditJson({ error: "审计登录暂不可用，请联系管理员。" }, 503);
  const limited = auditRateLimit(request, "login");
  if (limited) return limited;

  const body = await auditReadJson(request, 1024);
  if (!("value" in body)) return body;
  const input = loginInput.safeParse(body.value);
  if (!input.success || !auditPasswordMatches(input.data.password)) {
    return auditJson({ error: "密码不正确，请重新输入。" }, 401);
  }
  return setAuditSession(auditJson({ ok: true }), true);
}
