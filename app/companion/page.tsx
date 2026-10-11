import type { Metadata, Viewport } from "next";
import { Noto_Sans_SC } from "next/font/google";
import { CompanionExperience } from "@/components/companion/companion-experience";
import "./companion.css";

const companionFont = Noto_Sans_SC({ display: "swap", preload: false });

export const metadata: Metadata = {
  title: "直播伴侣",
  description: "随直播，一起待一会儿。复制热门弹幕，记录三千牛棚的陪伴时光。",
  alternates: { canonical: "/companion" },
};
export const viewport: Viewport = { themeColor: "#172b24", colorScheme: "dark" };

export default function CompanionPage() { return <div className={companionFont.className}><CompanionExperience /></div>; }
