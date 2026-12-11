import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { VideosManager } from "@/components/videos-manager";
import { parseVideos } from "@/lib/videos";
import { parseTimelineEvents } from "@/lib/timeline-events";
import { parsePeople } from "@/lib/content";
import { parseHomeMoments } from "@/lib/home-moments";
import { readLocalContent } from "@/lib/local-content-store";
import { collectVideoReferences } from "@/lib/video-references";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "视频资料库维护", robots: { index: false, follow: false } };

export default async function ManageVideosPage() {
  if (process.env.NODE_ENV !== "development") notFound();
  const [videosFile, peopleFile, eventsFile, momentsFile] = await Promise.all([
    readLocalContent<unknown>("videos.json"),
    readLocalContent<unknown>("people.json"),
    readLocalContent<unknown>("timeline-events.json"),
    readLocalContent<unknown>("home-moments.json"),
  ]);
  const initialVideos = parseVideos(videosFile.value);
  const people = parsePeople(peopleFile.value);
  const allTimelineEvents = parseTimelineEvents(eventsFile.value);
  const homeMomentsConfig = parseHomeMoments(momentsFile.value);
  const references = collectVideoReferences(people, allTimelineEvents, homeMomentsConfig);
  return <div className="manager-page shell"><header className="manager-heading"><p>LOCAL CONTENT MANAGER</p><h1>视频资料库维护</h1><span>视频只保存一份，由嘉宾、行程和首页精选通过永久 ID 共同引用。</span></header><VideosManager initialVideos={initialVideos} initialVersion={videosFile.version} initialReferences={references} /></div>;
}
