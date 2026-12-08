import type { Metadata } from "next";
import { Suspense } from "react";
import "./journey.css";
import { JourneyStartHero } from "@/components/journey/journey-start-hero";
import { TimelineExplorer } from "@/components/timeline-explorer";
import { TimelineJourneyTraveler } from "@/components/timeline-journey-traveler";
import { timelineEvents } from "@/lib/timeline-events";

export const metadata: Metadata = {
  title: "户外回忆世界",
  description: "沿着三千牛棚的真实户外行程路线图，重温每一次线下相遇与精彩瞬间。",
  alternates: { canonical: "/journey" },
};

export default function JourneyPage() {
  return (
    <div className="journey-page home-journey" data-timeline-journey>
      <JourneyStartHero />
      <div className="shell">
        <Suspense fallback={null}>
          <TimelineExplorer events={timelineEvents} />
        </Suspense>
      </div>
      <TimelineJourneyTraveler />
    </div>
  );
}
