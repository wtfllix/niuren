import type { Metadata } from "next";
import Link from "next/link";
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
    <header className="manager-heading"><h1>上海冠军赛预测</h1>{process.env.NODE_ENV === "development" ? <ManageNav active="shanghai-2026" /> : <nav className="manager-section-nav"><Link href="/manage/comments">留言审核</Link><Link href="/manage/danmu-hot">弹幕热榜</Link><Link href="/manage/users">用户管理</Link><span className="is-active">赛事预测</span></nav>}</header>
    <ShanghaiPredictionManager />
  </div>;
}
