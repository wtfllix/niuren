import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ManageNav } from "@/components/manage-nav";
import { PeopleManager } from "@/components/people-manager";
import { people } from "@/lib/content";
import { videos } from "@/lib/videos";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "内容维护",
  robots: { index: false, follow: false },
};

export default function ManagePage() {
  if (process.env.NODE_ENV !== "development") notFound();

  return (
    <div className="manager-page shell">
      <header className="manager-heading">
        <p>LOCAL CONTENT MANAGER</p>
        <h1>嘉宾档案维护</h1>
        <span>这里只在本地开发环境开放。修改完成后点击保存，不需要直接编辑 JSON。</span>
        <ManageNav active="people" />
      </header>
      <PeopleManager initialPeople={people} initialVideos={videos} />
    </div>
  );
}
