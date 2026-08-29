import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ManageNav } from "@/components/manage-nav";
import { VideosManager } from "@/components/videos-manager";
import { videos } from "@/lib/videos";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "视频资料库维护", robots: { index: false, follow: false } };

export default function ManageVideosPage() {
  if (process.env.NODE_ENV !== "development") notFound();
  return <div className="manager-page shell"><header className="manager-heading"><p>LOCAL CONTENT MANAGER</p><h1>视频资料库维护</h1><span>视频只保存一份，由嘉宾、行程和首页精选通过永久 ID 共同引用。</span><ManageNav active="videos" /></header><VideosManager initialVideos={videos} /></div>;
}
