import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { ManageNav } from "@/components/manage-nav";
import { ShanghaiPredictionManager } from "@/components/shanghai-prediction-manager";
import { getCommentAdminIdentity } from "@/lib/comment-admin";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "上海冠军赛预测管理", robots: { index: false, follow: false } };

export default async function ShanghaiPredictionManagePage() {
  if (!await getCommentAdminIdentity(await headers())) notFound();
  return <div className="shell manager-page">
    <header className="manager-heading"><h1>上海冠军赛预测</h1><ManageNav active="shanghai-2026" /></header>
    <ShanghaiPredictionManager />
  </div>;
}
