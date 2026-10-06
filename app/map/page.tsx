import type { Metadata } from "next";
import { MapExperience } from "@/components/niuzai-map/map-experience";

export const metadata: Metadata = {
  title: "牛崽地图",
  description: "看看全国的牛崽，都藏在哪里。",
  alternates: { canonical: "/map" },
  openGraph: { title: "牛崽地图｜牛棚", description: "看看全国的牛崽，都藏在哪里。", url: "/map" },
};

export default function MapPage() {
  return <MapExperience />;
}
