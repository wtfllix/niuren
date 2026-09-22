import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { StreamerConsole } from "@/components/streamer-console";
import { getCommentAdminIdentity } from "@/lib/comment-admin";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "主播工作台",
  description: "直播中的弹幕、礼物和上头条实时工作台。",
  alternates: { canonical: "/danmu/studio" },
  robots: { index: false, follow: false },
};

export default async function StreamerStudioPage() {
  if (!await getCommentAdminIdentity(await headers())) notFound();
  return <div className="studio-page"><StreamerConsole /></div>;
}
