import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { ManageNav } from "@/components/manage-nav";
import { AnalyticsDashboard } from "@/components/analytics/analytics-dashboard";
import { getCommentAdminIdentity } from "@/lib/comment-admin";
import "./analytics.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "运营监控",
  robots: { index: false, follow: false },
};

export default async function AnalyticsManagePage() {
  if (!await getCommentAdminIdentity(await headers())) notFound();
  return (
    <div className="shell manager-page analytics-page">
      <header className="manager-heading">
        <p>OPERATIONS DASHBOARD</p>
        <h1>运营监控</h1>
        <span>汇总已落库的用户、直播伴侣、互动与运营状态。实时数据 30 秒刷新，普通统计 60 秒刷新；未接入可信来源的指标会明确标注“暂不支持”。</span>
        <ManageNav active="analytics" />
      </header>
      <AnalyticsDashboard />
    </div>
  );
}
