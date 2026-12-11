import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { MusicManager } from "@/components/music-manager";
import { parseMusic } from "@/lib/music";
import { readLocalContent } from "@/lib/local-content-store";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "音乐维护",
  robots: { index: false, follow: false },
};

export default async function MusicManagePage() {
  if (process.env.NODE_ENV !== "development") notFound();
  const musicFile = await readLocalContent<unknown>("music.json");
  const initialMusic = parseMusic(musicFile.value);

  return (
    <div className="manager-page shell">
      <header className="manager-heading">
        <p>LOCAL CONTENT MANAGER</p>
        <h1>音乐播放器维护</h1>
        <span>上传歌曲后会转换为网页通用格式，保存后刷新网站即可生效。</span>
      </header>
      <MusicManager initialMusic={initialMusic} initialVersion={musicFile.version} />
    </div>
  );
}
