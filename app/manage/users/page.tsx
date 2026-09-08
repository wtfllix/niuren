import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { getCommentAdminIdentity } from "@/lib/comment-admin";
import { UserManager } from "@/components/user-manager";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "用户管理", robots: { index: false, follow: false } };
export default async function UserManagePage() {
  if (!await getCommentAdminIdentity(await headers())) notFound();
  return <div className="shell manager-page"><header className="manager-heading"><h1>用户管理</h1><nav className="manager-section-nav"><Link href="/manage/comments">留言审核</Link><Link href="/manage/danmu-hot">弹幕热榜</Link><span className="is-active">用户管理</span><Link href="/manage/shanghai-2026">赛事预测</Link></nav></header><UserManager /></div>;
}
