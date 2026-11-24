import type { Metadata, Viewport } from "next";
import "./globals.css";
import "./account.css";
import "./home-brand-fonts.css";
import "./brand-v1.css";
import { CloudflareAnalytics } from "@/components/cloudflare-analytics";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { SiteDoodles } from "@/components/site-doodles";
import { MusicPlayer } from "@/components/music-player";
import { SiteShell } from "@/components/site-shell";
import { AnnouncementPrompt } from "@/components/announcement-prompt";
import { PointFeedback } from "@/components/point-feedback";
import { CompanionToastProvider } from "@/components/companion/companion-toast";
import { siteConfig } from "@/lib/site";
import { copy } from "@/lib/copy";
import { music } from "@/lib/music";

export const metadata: Metadata = {
  metadataBase: new URL(siteConfig.url),
  title: {
    default: copy.seo.defaultTitle,
    template: copy.seo.titleTemplate,
  },
  description: siteConfig.description,
  applicationName: siteConfig.name,
  authors: [{ name: siteConfig.name }],
  creator: siteConfig.name,
  alternates: { canonical: "/" },
  openGraph: {
    type: "website",
    locale: "zh_CN",
    siteName: siteConfig.name,
    title: copy.seo.homeOpenGraphTitle,
    description: siteConfig.description,
    url: "/",
  },
  twitter: {
    card: "summary_large_image",
    title: siteConfig.name,
    description: siteConfig.description,
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#ece4d3",
  colorScheme: "light",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="zh-CN">
      <body>
        <CompanionToastProvider>
        <a className="skip-link" href="#main-content">{copy.accessibility.skipLink}</a>
        <SiteShell
          header={<SiteHeader />}
          decorations={<SiteDoodles />}
          music={<MusicPlayer {...music} />}
          footer={<SiteFooter />}
          siteEffects={<><AnnouncementPrompt /><PointFeedback /><CloudflareAnalytics /></>}
        >{children}</SiteShell>
        </CompanionToastProvider>
      </body>
    </html>
  );
}
