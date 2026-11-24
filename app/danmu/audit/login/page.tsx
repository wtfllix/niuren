import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auditAuthConfigured, hasAuditSession } from "@/lib/danmu/audit-auth";
import { AuditLoginForm } from "./audit-login-form";

export const dynamic = "force-dynamic";

export default async function AuditLoginPage() {
  if (hasAuditSession(await headers())) redirect("/danmu/audit");
  return <div className="audit-login">
    <section className="audit-login-panel" aria-labelledby="audit-login-title">
      <h1 id="audit-login-title">三千牛棚 · 弹幕审计</h1>
      <AuditLoginForm configured={auditAuthConfigured()} />
    </section>
  </div>;
}
