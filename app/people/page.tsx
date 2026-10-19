import "animal-island-ui/style";
import "../ui/animal-theme.css";
import "./people.css";
import type { Metadata } from "next";
import { PeopleDirectory } from "@/components/people-directory";
import { people } from "@/lib/content";
import { copy } from "@/lib/copy";

export const metadata: Metadata = {
  title: copy.seo.peopleTitle,
  description: copy.seo.peopleDescription,
  alternates: { canonical: "/people" },
  openGraph: {
    title: copy.seo.peopleOpenGraphTitle,
    description: copy.seo.peopleDescription,
    url: "/people",
  },
};

export default function PeoplePage() {
  return (
    <div className="shell page-shell">
      <PeopleDirectory people={people} />
    </div>
  );
}
