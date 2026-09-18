import type { Metadata } from "next";
import { PubgTool } from "@/components/pubg-tool";

export const metadata: Metadata = {
  title: "PUBG 工具箱",
  description: "泰戈密室地图与 PUBG 实用工具。",
  alternates: { canonical: "/pubg" },
  openGraph: {
    title: "PUBG 工具箱｜牛棚",
    description: "泰戈密室地图与 PUBG 实用工具。",
    url: "/pubg",
  },
};

export default function PubgPage() {
  return <PubgTool />;
}
