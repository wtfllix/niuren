import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { CommentManager } from "@/components/comment-manager";
import { getCommentAdminIdentity } from "@/lib/comment-admin";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "留言审核",
  robots: { index: false, follow: false },
};

export default async function CommentManagePage() {
  const identity = await getCommentAdminIdentity(await headers());
  if (!identity) notFound();

  return (
    <div className="manager-page shell">
      <header className="manager-heading">
        <p>COMMENT MODERATION</p>
        <h1>公开留言审核</h1>
        <span>统一审核嘉宾留言、行程留言与“想对牛人说”便利贴，通过后才会在对应页面公开展示。</span>
        <nav className="manager-section-nav" aria-label="线上管理模块"><span className="is-active">留言审核</span><Link href="/manage/danmu-hot">弹幕热榜</Link><Link href="/manage/users">用户管理</Link><Link href="/manage/shanghai-2026">赛事预测</Link></nav>
      </header>
      <CommentManager />
    </div>
  );
}
