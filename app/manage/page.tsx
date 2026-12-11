import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PeopleManager } from "@/components/people-manager";
import { parsePeople } from "@/lib/content";
import { parseVideos } from "@/lib/videos";
import { readLocalContent } from "@/lib/local-content-store";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "内容维护",
  robots: { index: false, follow: false },
};

export default async function ManagePage() {
  if (process.env.NODE_ENV !== "development") notFound();
  const [peopleFile, videosFile] = await Promise.all([
    readLocalContent<unknown>("people.json"),
    readLocalContent<unknown>("videos.json"),
  ]);
  const initialPeople = parsePeople(peopleFile.value);
  const initialVideos = parseVideos(videosFile.value);

  return (
    <div className="manager-page shell">
      <header className="manager-heading">
        <p>LOCAL CONTENT MANAGER</p>
        <h1>嘉宾档案维护</h1>
        <span>这里只在本地开发环境开放。修改完成后点击保存，不需要直接编辑 JSON。</span>
      </header>
      <PeopleManager initialPeople={initialPeople} initialVideos={initialVideos} initialVersion={peopleFile.version} initialVideoVersion={videosFile.version} />
    </div>
  );
}
