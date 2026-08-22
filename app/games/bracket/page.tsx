import type { Metadata } from "next";
import { BracketGame } from "@/components/bracket-game";
import { people } from "@/lib/content";
import { copy } from "@/lib/copy";

export const metadata: Metadata = {
  title: copy.seo.bracketGameTitle,
  description: copy.seo.bracketGameDescription,
  robots: { index: false, follow: false },
  alternates: { canonical: "/games/bracket" },
  openGraph: {
    title: `${copy.seo.bracketGameTitle}｜${copy.site.name}`,
    description: copy.seo.bracketGameDescription,
    url: "/games/bracket",
  },
};

export default function BracketGamePage() {
  return <div className="game-page shell"><BracketGame people={people} /></div>;
}
