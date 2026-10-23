import type { Metadata, Viewport } from "next";
import { MergeCalfGame } from "@/components/merge-calf/merge-calf-game";

export const metadata: Metadata = {
  title: "合成大牛崽 · 牛崽玩具箱",
  description: "瞄准、投放，碰一碰就长大。来牛崽玩具箱挑战你的合成纪录。",
  alternates: { canonical: "/games/merge-calf" },
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: "#e5eff5",
  viewportFit: "cover",
};

export default function MergeCalfPage() {
  return <MergeCalfGame />;
}
