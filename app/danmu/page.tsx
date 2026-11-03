import type { Metadata } from "next";
import { Suspense } from "react";
import { DanmuDashboard } from "@/components/danmu-dashboard";
import { copy } from "@/lib/copy";

export const metadata: Metadata = {
  title: copy.seo.danmuTitle,
  description: copy.seo.danmuDescription,
  alternates: { canonical: "/danmu" },
  openGraph: {
    title: `${copy.seo.danmuTitle}｜${copy.site.name}`,
    description: copy.seo.danmuDescription,
    url: "/danmu",
  },
};

export const dynamic = "force-dynamic";

export default function DanmuPage() {
  return (
    <div className="danmu-page shell">
      <header className="danmu-heading brand-banner">
        <p className="eyebrow">LIVE CHAT PULSE 📡</p>
        <h1>{copy.danmu.title}</h1>
        <p>{copy.danmu.description}</p>
      </header>
      <Suspense fallback={<div className="danmu-state-card">正在准备弹幕数据面板……</div>}>
        <DanmuDashboard />
      </Suspense>
    </div>
  );
}
