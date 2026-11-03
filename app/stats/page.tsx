import type { Metadata } from "next";
import { RatingStats } from "@/components/rating-stats";
import { copy } from "@/lib/copy";
import { timelineEvents } from "@/lib/timeline-events";

export const metadata: Metadata = {
  title: copy.seo.statsTitle,
  description: copy.seo.statsDescription,
  alternates: { canonical: "/stats" },
  openGraph: {
    title: `${copy.seo.statsTitle}｜${copy.site.name}`,
    description: copy.seo.statsDescription,
    url: "/stats",
  },
};

export default function StatsPage() {
  return (
    <div className="stats-page shell">
      <header className="stats-heading brand-banner">
        <p className="eyebrow">JOURNEY RATINGS ✨</p>
        <h1>{copy.stats.title}</h1>
        <p>{copy.stats.description}</p>
      </header>
      <RatingStats events={timelineEvents} />
    </div>
  );
}
