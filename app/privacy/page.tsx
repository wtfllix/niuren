import type { Metadata } from "next";
import { copy } from "@/lib/copy";

export const metadata: Metadata = {
  title: copy.privacy.title,
  description: copy.privacy.description,
  alternates: { canonical: "/privacy" },
};

const sections = [
  [copy.privacy.deviceTitle, copy.privacy.deviceDescription],
  [copy.privacy.ratingTitle, copy.privacy.ratingDescription],
  [copy.privacy.commentTitle, copy.privacy.commentDescription],
  [copy.privacy.noteTitle, copy.privacy.noteDescription],
  [copy.privacy.danmuHotTitle, copy.privacy.danmuHotDescription],
  [copy.privacy.analyticsTitle, copy.privacy.analyticsDescription],
  [copy.privacy.controlTitle, copy.privacy.controlDescription],
] as const;

export default function PrivacyPage() {
  return (
    <article className="page-shell shell privacy-page">
      <header className="page-heading">
        <p className="eyebrow">{copy.privacy.eyebrow}</p>
        <h1>{copy.privacy.title}</h1>
        <p>{copy.privacy.description}</p>
        <small>{copy.privacy.updated}</small>
      </header>
      <div className="privacy-sections">
        {sections.map(([title, description]) => (
          <section key={title}>
            <h2>{title}</h2>
            <p>{description}</p>
          </section>
        ))}
      </div>
    </article>
  );
}
