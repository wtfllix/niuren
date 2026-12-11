import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { RankingManager } from "@/components/ranking-manager";
import { parseRankingCatalog } from "@/lib/ranking-items";
import { readLocalContent } from "@/lib/local-content-store";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "夯拉榜维护", robots: { index: false, follow: false } };

export default async function ManageRankingPage() {
  if (process.env.NODE_ENV !== "development") notFound();
  const rankingFile = await readLocalContent<unknown>("ranking-items.json");
  const initialCatalog = parseRankingCatalog(rankingFile.value);
  return (
    <div className="manager-page shell">
      <header className="manager-heading">
        <p>LOCAL CONTENT MANAGER</p>
        <h1>夯拉榜维护</h1>
        <span>每个榜单拥有独立候选数据；前台可以切换榜单，访客的排序也会分别保存。</span>
      </header>
      <RankingManager initialCatalog={initialCatalog} initialVersion={rankingFile.version} />
    </div>
  );
}
