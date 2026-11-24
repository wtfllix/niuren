import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { DanmuAuditDashboard } from "@/components/danmu-audit/danmu-audit-dashboard";
import { hasAuditSession } from "@/lib/danmu/audit-auth";
import { AUDIT_LOGIN } from "@/lib/danmu/audit-types";

export const dynamic = "force-dynamic";

export default async function AuditPage() {
  if (!hasAuditSession(await headers())) redirect(AUDIT_LOGIN);
  return <DanmuAuditDashboard />;
}
