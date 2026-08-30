import type { Metadata } from "next";
import { RankingBoard } from "@/components/ranking-board";
import { copy } from "@/lib/copy";
import { rankingCatalog } from "@/lib/ranking-items";

export const metadata: Metadata = {
  title: copy.seo.rankingTitle,
  description: copy.seo.rankingDescription,
  alternates: { canonical: "/ranking" },
  openGraph: {
    title: `${copy.seo.rankingTitle}｜${copy.site.name}`,
    description: copy.seo.rankingDescription,
    url: "/ranking",
  },
};

export default function RankingPage() {
  return (
    <div className="ranking-page shell">
      <RankingBoard boards={rankingCatalog.boards} />
    </div>
  );
}
