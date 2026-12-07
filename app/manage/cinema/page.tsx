import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { CinemaManager } from "@/components/cinema-manager";
import { ManageNav } from "@/components/manage-nav";
import { getCommentAdminIdentity } from "@/lib/comment-admin";
import "./cinema-manager.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "牛棚放映厅管理",
  robots: { index: false, follow: false },
};

export default async function CinemaManagePage() {
  if (!await getCommentAdminIdentity(await headers())) notFound();
  return (
    <div className="shell manager-page">
      <header className="manager-heading">
        <p>NIU CINEMA ADMIN</p>
        <h1>牛棚放映厅管理</h1>
        <span>维护游戏分类与直播切片外部索引，支持 B 站链接解析与手动录入回退。</span>
        <ManageNav active="cinema" />
      </header>
      <CinemaManager />
    </div>
  );
}
