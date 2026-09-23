import type { Metadata } from "next";
import { ShanghaiPlayoffPrediction } from "@/components/shanghai-playoff-prediction";

export const metadata: Metadata = {
  title: "2026 上海冠军赛淘汰赛预测",
  description: "一次完成 2026 无畏契约上海冠军赛双败淘汰赛完整对阵预测。",
  alternates: { canonical: "/games/shanghai-2026-playoffs" },
  openGraph: {
    title: "2026 上海冠军赛淘汰赛预测｜三千牛棚",
    description: "预测最终四强、总决赛队伍与冠军。",
    url: "/games/shanghai-2026-playoffs",
    images: [{ url: "/images/shanghai-2026/hero.webp", width: 1600, height: 700 }],
  },
};

export default function ShanghaiPlayoffPredictionPage() {
  return <ShanghaiPlayoffPrediction />;
}
