import Link from "next/link";
import { siteConfig } from "@/lib/site";
import { copy } from "@/lib/copy";

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="shell footer-inner">
        <div>
          <p className="footer-brand">{copy.site.name}</p>
          <p>{copy.footer.tagline}</p>
        </div>
        <div className="footer-note">
          <p>{copy.footer.copyright}</p>
          <p><Link href="/privacy">{copy.footer.privacyLink}</Link></p>
          {siteConfig.correctionUrl ? <p><a href={siteConfig.correctionUrl}>{copy.footer.correctionLink}</a></p> : null}
        </div>
      </div>
    </footer>
  );
}
