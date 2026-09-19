import type { Metadata } from "next";
import { PubgTool } from "@/components/pubg-tool";

export const metadata: Metadata = {
  title: "PUBG 密室位置",
  description: "查看 PUBG 艾伦格、泰戈与米拉玛地图的密室位置。",
  alternates: { canonical: "/pubg" },
  openGraph: {
    title: "PUBG 密室位置｜牛棚",
    description: "查看 PUBG 艾伦格、泰戈与米拉玛地图的密室位置。",
    url: "/pubg",
  },
};

export default function PubgPage() {
  return <PubgTool />;
}
