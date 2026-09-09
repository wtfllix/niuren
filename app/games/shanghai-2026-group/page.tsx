import type { Metadata } from "next";
import { ShanghaiPrediction } from "@/components/shanghai-prediction";

export const metadata: Metadata = {
  title: "2026 上海冠军赛小组赛预测",
  description: "预测 2026 无畏契约上海冠军赛四个小组的 2-0 全胜晋级队伍和另一支晋级队伍。",
  alternates: { canonical: "/games/shanghai-2026-group" },
  openGraph: {
    title: "2026 上海冠军赛小组赛预测｜三千牛棚",
    description: "独立完成 A、B、C、D 四组晋级预测。",
    url: "/games/shanghai-2026-group",
    images: [{ url: "/images/shanghai-2026/hero.webp", width: 1600, height: 700 }],
  },
};

export default function ShanghaiGroupPredictionPage() {
  return <ShanghaiPrediction />;
}
