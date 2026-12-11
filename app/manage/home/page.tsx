import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { HomeMomentsManager } from "@/components/home-moments-manager";
import { parsePeople } from "@/lib/content";
import { parseVideos } from "@/lib/videos";
import { parseHomeMoments } from "@/lib/home-moments";
import { readLocalContent } from "@/lib/local-content-store";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "首页轮播维护",
  robots: { index: false, follow: false },
};

export default async function HomeManagePage() {
  if (process.env.NODE_ENV !== "development") notFound();
  const [momentsFile, videosFile, peopleFile] = await Promise.all([
    readLocalContent<unknown>("home-moments.json"),
    readLocalContent<unknown>("videos.json"),
    readLocalContent<unknown>("people.json"),
  ]);
  const initialConfig = parseHomeMoments(momentsFile.value);
  const initialVideos = parseVideos(videosFile.value);
  const initialPeople = parsePeople(peopleFile.value);

  return (
    <div className="manager-page shell">
      <header className="manager-heading">
        <p>LOCAL CONTENT MANAGER</p>
        <h1>首页轮播维护</h1>
        <span>上传片段会自动转换为 MP4 并生成首帧封面，保存设置后刷新首页即可生效。</span>
      </header>
      <HomeMomentsManager initialConfig={initialConfig} people={initialPeople} videos={initialVideos} initialVersion={momentsFile.version} />
    </div>
  );
}
