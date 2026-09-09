import type { Metadata } from "next";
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
    <header className="manager-heading"><p>DANMU CURATION</p><h1>弹幕热榜管理</h1><ManageNav active="danmu-hot" /></header>
    <DanmuHotManager />
  </div>;
}
