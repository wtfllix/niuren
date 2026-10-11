import type { Metadata } from "next";
import { PubgTool } from "@/components/pubg-tool";

export const metadata: Metadata = {
  title: "PUBG 地图工具",
  description: "查看 PUBG 艾伦格、泰戈与米拉玛地图的密室位置，使用迫击炮测距工具。",
  alternates: { canonical: "/pubg" },
  openGraph: {
    title: "PUBG 地图工具｜牛棚",
    description: "查看 PUBG 艾伦格、泰戈与米拉玛地图的密室位置，使用迫击炮测距工具。",
    url: "/pubg",
  },
};

export default function PubgPage() {
  return <PubgTool />;
}
