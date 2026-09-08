import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { DanmuHotManager } from "@/components/danmu-hot-manager";
import { ManageNav } from "@/components/manage-nav";
import { getCommentAdminIdentity } from "@/lib/comment-admin";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "弹幕热榜管理", robots: { index: false, follow: false } };

export default async function ManageDanmuHotPage() {
  const identity = await getCommentAdminIdentity(await headers());
  if (!identity) notFound();
  return <div className="manager-page shell">
    <header className="manager-heading"><p>DANMU CURATION</p><h1>弹幕热榜管理</h1>{process.env.NODE_ENV === "development" ? <ManageNav active="danmu-hot" /> : <nav className="manager-section-nav" aria-label="线上管理模块"><Link href="/manage/comments">留言审核</Link><span className="is-active">弹幕热榜</span><Link href="/manage/users">用户管理</Link><Link href="/manage/shanghai-2026">赛事预测</Link></nav>}</header>
    <DanmuHotManager />
  </div>;
}
