import Link from "next/link";
import { copy } from "@/lib/copy";
import { VisitorBanner } from "@/components/visitor-banner";
import { SiteNavigation } from "@/components/site-navigation";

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
        <SiteNavigation />
      </div>
    </header>
  );
}
