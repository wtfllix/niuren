import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ManageNav } from "@/components/manage-nav";
import { TimelineEventsManager } from "@/components/timeline-events-manager";
import { availableTimelineVideos, timelineEvents } from "@/lib/timeline-events";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "行程节点维护", robots: { index: false, follow: false } };

export default function ManageEventsPage() {
  if (process.env.NODE_ENV !== "development") notFound();
  return (
    <div className="manager-page shell">
      <header className="manager-heading">
        <p>LOCAL CONTENT MANAGER</p>
        <h1>行程节点维护</h1>
        <span>参与者是自由文本，不要求绑定嘉宾档案；视频关联也可以留空。</span>
        <ManageNav active="events" />
      </header>
      <TimelineEventsManager initialEvents={timelineEvents} availableVideos={availableTimelineVideos} />
    </div>
  );
}
