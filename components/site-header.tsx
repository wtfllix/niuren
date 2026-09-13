import Link from "next/link";
import Image from "next/image";
import { copy } from "@/lib/copy";
import { VisitorBanner } from "@/components/visitor-banner";
import { HomeCheckinPill } from "@/components/home-checkin-pill";
import { SiteNavigation } from "@/components/site-navigation";

export function SiteHeader() {
  return (
    <header className="site-header">
      <div className="shell header-inner">
        <Link href="/" className="brand" aria-label={copy.accessibility.homeLinkLabel}>
          <Image
            className="brand-logo"
            src="/images/site-brand.png"
            alt=""
            width={2111}
            height={745}
            sizes="(max-width: 760px) 180px, 220px"
            priority
          />
        </Link>
        <div className="header-community-status">
          <VisitorBanner />
          <HomeCheckinPill />
        </div>
        <SiteNavigation />
      </div>
    </header>
  );
}
