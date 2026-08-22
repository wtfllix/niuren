import type { Metadata } from "next";
import { BlindRankingGame } from "@/components/blind-ranking-game";
import { people } from "@/lib/content";
import { copy } from "@/lib/copy";

export const metadata: Metadata = {
  title: copy.seo.blindGameTitle,
  description: copy.seo.blindGameDescription,
  robots: { index: false, follow: false },
  alternates: { canonical: "/games/blind" },
  openGraph: {
    title: `${copy.seo.blindGameTitle}｜${copy.site.name}`,
    description: copy.seo.blindGameDescription,
    url: "/games/blind",
  },
};

export default function BlindGamePage() {
  return <div className="game-page shell"><BlindRankingGame people={people} /></div>;
}
