import type { Metadata } from "next";
import Link from "next/link";
import { copy } from "@/lib/copy";

export const metadata: Metadata = {
  title: `${copy.calfNote.title}｜${copy.site.name}`,
  description: [...copy.calfNote.paragraphs, ...copy.calfNote.closing].join(""),
  alternates: { canonical: "/calf-note" },
};

export default function CalfNotePage() {
  return (
    <main className="calf-note-page">
      <article className="calf-note-card">
        <span className="calf-note-mark" aria-hidden="true">🐮</span>
        <p className="calf-note-eyebrow">{copy.calfNote.eyebrow}</p>
        <h1>{copy.calfNote.title}</h1>
        <div className="calf-note-copy">
          {copy.calfNote.paragraphs.map((paragraph, index) => (
            <p className={index === 0 ? "calf-note-intro" : undefined} key={paragraph}>{paragraph}</p>
          ))}
        </div>
        <div className="calf-note-closing">
          {copy.calfNote.closing.map((paragraph) => <p key={paragraph}>{paragraph}</p>)}
        </div>
        <Link className="calf-note-back" href="/#timeline-title">
          {copy.calfNote.backHome}<span aria-hidden="true"> →</span>
        </Link>
      </article>
    </main>
  );
}
