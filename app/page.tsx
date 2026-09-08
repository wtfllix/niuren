import Link from "next/link";
import { JsonLd } from "@/components/json-ld";
import { MomentReplay } from "@/components/moment-replay";
import { TimelineJourneyTraveler } from "@/components/timeline-journey-traveler";
import { TimelineExplorer } from "@/components/timeline-explorer";
import { timelineEvents } from "@/lib/timeline-events";
import { copy } from "@/lib/copy";
import { siteConfig } from "@/lib/site";
import { homeMoments } from "@/lib/home-moments";
import { HomeLoginPrompt } from "@/components/account-controls";

export default function HomePage() {
  return (
    <>
      <HomeLoginPrompt />
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "WebSite",
          name: siteConfig.name,
          url: siteConfig.url,
          description: siteConfig.description,
        }}
      />
      <div className="home-journey" data-timeline-journey>
        <section className="moment-hero shell" aria-labelledby="home-title">
          <div className="moment-hero-intro">
            <h1 id="home-title">{copy.home.title}</h1>
            <p className="moment-hero-subtitle">{copy.home.subtitle}</p>
            <div className="moment-intro-route" aria-hidden="true">
              <span className="moment-scroll-cue">
                <svg viewBox="0 0 22 58">
                  <polyline points="3,3 11,11 19,3" />
                  <polyline points="3,22 11,30 19,22" />
                  <polyline points="3,41 11,49 19,41" />
                </svg>
              </span>
              <svg viewBox="0 0 420 210" preserveAspectRatio="none">
                <path data-journey-segment data-journey-order="0" className="moment-intro-line-progress" pathLength="1" d="M18 30 C 118 8, 174 74, 115 111 C 58 147, 154 196, 286 151 C 342 132, 370 158, 392 190" />
                <circle cx="18" cy="30" r="7" />
              </svg>
            </div>
            <Link className="calf-note-link" href="/calf-note">
              <span aria-hidden="true">🐮</span>
              <span>{copy.home.calfNoteLink}</span>
              <span className="calf-note-link-arrow" aria-hidden="true">→</span>
            </Link>
          </div>
          <MomentReplay {...homeMoments} />
        </section>
        <div className="shell"><TimelineExplorer events={timelineEvents} /></div>
        <TimelineJourneyTraveler />
      </div>
    </>
  );
}
