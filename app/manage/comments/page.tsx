import type { Metadata } from "next";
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
        <h1>嘉宾留言审核</h1>
        <span>留言只有审核通过后才会显示在对应嘉宾的节点弹窗中。</span>
      </header>
      <CommentManager />
    </div>
  );
}
