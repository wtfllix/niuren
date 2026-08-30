import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ManageNav } from "@/components/manage-nav";
import { RankingManager } from "@/components/ranking-manager";
import { rankingCatalog } from "@/lib/ranking-items";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "夯拉榜维护", robots: { index: false, follow: false } };

export default function ManageRankingPage() {
  if (process.env.NODE_ENV !== "development") notFound();
  return (
    <div className="manager-page shell">
      <header className="manager-heading">
        <p>LOCAL CONTENT MANAGER</p>
        <h1>夯拉榜维护</h1>
        <span>每个榜单拥有独立候选数据；前台可以切换榜单，访客的排序也会分别保存。</span>
        <ManageNav active="ranking" />
      </header>
      <RankingManager initialCatalog={rankingCatalog} />
    </div>
  );
}
