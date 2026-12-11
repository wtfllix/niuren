import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { TimelineEventsManager } from "@/components/timeline-events-manager";
import { parseTimelineEvents } from "@/lib/timeline-events";
import { parsePeople } from "@/lib/content";
import { parseVideos } from "@/lib/videos";
import { readLocalContent } from "@/lib/local-content-store";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "行程节点维护", robots: { index: false, follow: false } };

export default async function ManageEventsPage() {
  if (process.env.NODE_ENV !== "development") notFound();
  const [eventsFile, videosFile, peopleFile] = await Promise.all([
    readLocalContent<unknown>("timeline-events.json"),
    readLocalContent<unknown>("videos.json"),
    readLocalContent<unknown>("people.json"),
  ]);
  const initialEvents = parseTimelineEvents(eventsFile.value);
  const initialVideos = parseVideos(videosFile.value);
  const initialPeople = parsePeople(peopleFile.value);
  const availableVideos = initialVideos.map((video) => ({
    ...video,
    personName: initialPeople.filter((person) => person.videoIds.includes(video.id)).map((person) => person.name).join("、") || "未关联嘉宾",
  }));
  return (
    <div className="manager-page shell">
      <header className="manager-heading">
        <p>LOCAL CONTENT MANAGER</p>
        <h1>行程节点维护</h1>
        <span>参与者是自由文本，不要求绑定嘉宾档案；视频关联也可以留空。</span>
      </header>
      <TimelineEventsManager initialEvents={initialEvents} availableVideos={availableVideos} initialVersion={eventsFile.version} initialVideoVersion={videosFile.version} />
    </div>
  );
}
