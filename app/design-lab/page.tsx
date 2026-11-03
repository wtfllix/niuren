import type { Metadata } from "next";
import { DesignLab } from "@/components/design-lab/design-lab";

export const metadata: Metadata = {
  title: "融合风视觉实验室 · V1",
  description: "三千牛棚的轻立体与手绘绘本视觉实验。所有交互均为本地演示。",
  robots: { index: false, follow: false },
  alternates: { canonical: "/design-lab" },
};

export default function DesignLabPage() {
  return <DesignLab />;
}
