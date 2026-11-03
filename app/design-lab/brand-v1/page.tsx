import type { Metadata } from "next";
import { BrandShowroom } from "@/components/design-lab/brand-v1/showroom";

export const metadata: Metadata = {
  title: "品牌视觉组件样板间 V1",
  description: "三千牛棚的材质、控件与手绘品牌融合实验。",
  robots: { index: false, follow: false },
  alternates: { canonical: "/design-lab/brand-v1" },
};

export default async function BrandShowroomPage({ searchParams }: { searchParams: Promise<{ typography?: string }> }) {
  const { typography } = await searchParams;
  return <BrandShowroom initialTypography={typography === "current" ? "current" : "island"} />;
}
