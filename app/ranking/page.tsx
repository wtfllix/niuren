import type { Metadata } from "next";
import { RankingBoard } from "@/components/ranking-board";
import { people } from "@/lib/content";
import { copy } from "@/lib/copy";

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
      <RankingBoard people={people} />
    </div>
  );
}
