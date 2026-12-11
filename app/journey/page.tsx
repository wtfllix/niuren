import type { Metadata } from "next";
import { Suspense } from "react";
import "./journey.css";
import { JourneySharedDecoration } from "@/components/journey/journey-shared-decoration";
import { JourneyStage } from "@/components/journey/journey-stage";
import { createJourneyArtworkMap } from "@/lib/journey-artworks";
import { timelineEvents } from "@/lib/timeline-events";

export const metadata: Metadata = {
  title: "三千牛棚 · 户外",
  description: "沿着三千牛棚的真实户外行程章节，重温每一次线下相遇、影像档案与精彩瞬间。",
  alternates: { canonical: "/journey" },
};

export default function JourneyPage() {
  const artworks = createJourneyArtworkMap(timelineEvents);
  return (
    <div className="journey-page">
      <JourneySharedDecoration />
      <Suspense fallback={null}>
        <JourneyStage events={timelineEvents} artworks={artworks} />
      </Suspense>
    </div>
  );
}
