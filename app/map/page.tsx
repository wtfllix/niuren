import type { Metadata } from "next";
import { ChinaMap } from "@/components/niuzai-map/china-map";
import { mockCurrentLocation, mockOverseasData, mockProvinceData } from "@/components/niuzai-map/mock-data";

export const metadata: Metadata = {
  title: "牛崽地图",
  description: "看看全国的牛崽，都藏在哪里。",
  alternates: { canonical: "/map" },
  openGraph: { title: "牛崽地图｜牛棚", description: "看看全国的牛崽，都藏在哪里。", url: "/map" },
};

export default function MapPage() {
  return <ChinaMap data={mockProvinceData} overseasData={mockOverseasData} currentLocation={mockCurrentLocation} />;
}
