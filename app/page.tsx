import { TimelineTimeMachine } from "@/components/timeline-time-machine";
import { timelineVideoTargets } from "@/lib/timeline-time-machine";
import "./home-brand.css";
import { JsonLd } from "@/components/json-ld";
import { MomentReplay } from "@/components/moment-replay";
import { HomeCinemaStrip } from "@/components/home-cinema-strip";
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
            <div className="moment-hero-heading">
              <h1 id="home-title">{copy.home.title}</h1>
              <p className="moment-hero-subtitle">{copy.home.subtitle}</p>
            </div>
            <div className="moment-intro-route">
              <svg role="img" aria-label="坐好扶稳，下一站户外！" viewBox="0 0 420 210" preserveAspectRatio="none">
                <defs>
                  <path id="home-intro-caption-path" d="M115 111 C 58 147, 154 196, 286 151 C 342 132, 370 158, 392 190" />
                </defs>
                <path data-journey-segment data-journey-order="0" className="moment-intro-line-progress" pathLength="1" d="M18 30 C 118 8, 174 74, 115 111 C 58 147, 154 196, 286 151 C 342 132, 370 158, 392 190" />
                <circle cx="18" cy="30" r="7" />
                <text className="moment-route-caption" dy="-11">
                  <textPath href="#home-intro-caption-path" startOffset="25%">坐好扶稳，下一站户外！</textPath>
                </text>
              </svg>
              <p className="moment-route-caption-mobile">坐好扶稳，下一站户外！</p>
            </div>
            <TimelineTimeMachine targets={timelineVideoTargets(timelineEvents)} />
            <HomeCinemaStrip />
          </div>
          <MomentReplay {...homeMoments} />
        </section>
        <div className="shell"><TimelineExplorer events={timelineEvents} /></div>
        <TimelineJourneyTraveler />
      </div>
    </>
  );
}
