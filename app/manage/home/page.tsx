import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { HomeMomentsManager } from "@/components/home-moments-manager";
import { ManageNav } from "@/components/manage-nav";
import { people } from "@/lib/content";
import { videos } from "@/lib/videos";
import { homeMomentsConfig } from "@/lib/home-moments";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "首页轮播维护",
  robots: { index: false, follow: false },
};

export default function HomeManagePage() {
  if (process.env.NODE_ENV !== "development") notFound();

  return (
    <div className="manager-page shell">
      <header className="manager-heading">
        <p>LOCAL CONTENT MANAGER</p>
        <h1>首页轮播维护</h1>
        <span>上传片段会自动转换为 MP4 并生成首帧封面，保存设置后刷新首页即可生效。</span>
        <ManageNav active="home" />
      </header>
      <HomeMomentsManager initialConfig={homeMomentsConfig} people={people} videos={videos} />
    </div>
  );
}
