import Link from "next/link";
import { copy } from "@/lib/copy";
import { VisitorBanner } from "@/components/visitor-banner";

export function SiteHeader() {
  return (
    <header className="site-header">
      <div className="shell header-inner">
        <Link href="/" className="brand" aria-label={copy.accessibility.homeLinkLabel}>
          <span className="brand-mark" aria-hidden="true">{copy.site.logoMark}</span>
          <span>
            <strong>{copy.site.name}</strong>
            {copy.site.logoSubtitle ? <small>{copy.site.logoSubtitle}</small> : null}
          </span>
        </Link>
        <VisitorBanner />
        <nav className="main-nav" aria-label={copy.accessibility.mainNavigationLabel}>
          <Link href="/">{copy.navigation.home}</Link>
          <a href="https://www.huya.com/116864" target="_blank" rel="noopener noreferrer">{copy.navigation.liveRoom}</a>
          <Link href="/people">{copy.navigation.people}</Link>
          <Link href="/ranking">{copy.navigation.ranking}</Link>
          <Link href="/stats">{copy.navigation.stats}</Link>
          <a href="https://kook.vip/2LFfNQ" target="_blank" rel="noopener noreferrer">{copy.navigation.community}</a>
        </nav>
      </div>
    </header>
  );
}
