import type { Metadata } from "next";
import { DanmuHotBoard } from "@/components/danmu-hot-board";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "弹幕热榜",
  description: "查看人工精选的历史弹幕刷屏榜和点赞榜，收藏你记得的直播间名场面。",
  alternates: { canonical: "/danmu/hot" },
};

export default function DanmuHotPage() {
  return <div className="danmu-hot-page shell">
    <header className="danmu-hot-heading brand-banner">
      <p className="eyebrow">DANMU HOT 100 🔥</p>
      <h1>弹幕热榜</h1>
      <p>每天的刷屏弹幕先进入候选库，人工精选后才会留在这里。一个榜看发送次数，一个榜看大家的点赞。</p>
    </header>
    <DanmuHotBoard />
  </div>;
}
