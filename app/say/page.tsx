import type { Metadata } from "next";
import { NiurenNoteWall } from "@/components/niuren-note-wall";
import { copy } from "@/lib/copy";
import { demoNiurenNotes } from "@/lib/niuren-note-demo";

export const metadata: Metadata = {
  title: copy.seo.sayTitle,
  description: copy.seo.sayDescription,
  alternates: { canonical: "/say" },
  openGraph: {
    title: `${copy.seo.sayTitle}｜${copy.site.name}`,
    description: copy.seo.sayDescription,
    url: "/say",
  },
};

export default function SayToNiurenPage() {
  return (
    <div className="say-page">
      <div className="shell">
        <NiurenNoteWall fallbackNotes={process.env.NODE_ENV === "development" ? demoNiurenNotes : []} />
      </div>
    </div>
  );
}
