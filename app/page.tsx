import Link from "next/link";
import { JsonLd } from "@/components/json-ld";
import { TimelineExplorer } from "@/components/timeline-explorer";
import { ArrowUpRightIcon } from "@/components/icons";
import { people } from "@/lib/content";
import { siteConfig } from "@/lib/site";
import { copy } from "@/lib/copy";
import { danmaku } from "@/lib/danmaku";
import { DanmakuWall } from "@/components/danmaku-wall";
import { VisitorBanner } from "@/components/visitor-banner";

export default function HomePage() {
  return (
    <>
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "WebSite",
          name: siteConfig.name,
          url: siteConfig.url,
          description: siteConfig.description,
        }}
      />
      <section className="hero shell">
        <VisitorBanner />
        <div>
          {copy.home.eyebrow ? <p className="eyebrow">{copy.home.eyebrow}</p> : null}
          <h1>
            {copy.home.titleLine1}<br />
            {copy.home.titleLine2Prefix}<span>{copy.home.titleHighlight}</span>
          </h1>
          {copy.home.description ? <p className="hero-lead">{copy.home.description}</p> : null}
          <div className="hero-actions">
            <a href="#timeline-title" className="primary-button">{copy.home.primaryButton} <span>↓</span></a>
            <Link href="/people" className="text-button">{copy.home.secondaryButton} <ArrowUpRightIcon /></Link>
          </div>
        </div>
        <DanmakuWall {...danmaku} />
      </section>
      <div className="shell"><TimelineExplorer people={people} /></div>
    </>
  );
}
