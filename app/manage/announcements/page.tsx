import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { AnnouncementManager } from "@/components/announcement-manager";
import { ManageNav } from "@/components/manage-nav";
import { getCommentAdminIdentity } from "@/lib/comment-admin";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "公告管理", robots: { index: false, follow: false } };

export default async function AnnouncementManagePage() {
  if (!await getCommentAdminIdentity(await headers())) notFound();
  return <div className="shell manager-page">
    <header className="manager-heading"><p>SITE ANNOUNCEMENTS</p><h1>牛棚公告管理</h1><span>面向已登录用户发布需要明确确认的全站公告。</span><ManageNav active="announcements" /></header>
    <AnnouncementManager />
  </div>;
}
