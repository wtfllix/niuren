import Image from "next/image";
import Link from "next/link";
import { AnimalCard } from "@/components/ui/animal-card";
import { AnimalTag } from "@/components/ui/animal-tag";
import type { PersonSummary } from "@/lib/types";
import { formatDate } from "@/lib/format";
import { ArrowUpRightIcon } from "@/components/icons";
import { copy } from "@/lib/copy";

export function PersonCard({ person }: { person: PersonSummary }) {
  return (
    <Link href={`/people/${person.slug}`} className="people-card-link">
      <AnimalCard hoverable className="directory-card people-card">
        <div className="directory-photo">
          <Image
            src={person.timelinePhoto}
            alt={`${person.name}${copy.accessibility.photoAltSuffix}`}
            fill
            sizes="(max-width: 640px) 90vw, (max-width: 1100px) 45vw, 30vw"
          />
        </div>
        <div className="directory-card-body">
          <p className="archive-number">{copy.people.encounterPrefix} {person.id.replace(/\D/g, "").slice(-3) || "—"} {copy.people.encounterSuffix}</p>
          <h2>{person.name}</h2>
          <p className="directory-date">{copy.people.firstSeenPrefix} · {formatDate(person.firstSeen)}</p>
          <p>{person.summary}</p>
          <div className="card-tags people-card-tags">
            {person.tags.slice(0, 3).map((tag) => <AnimalTag key={tag} size="small" variant="outlined" className="people-card-tag">{tag}</AnimalTag>)}
          </div>
          <span className="card-link">{copy.people.cardLink} <ArrowUpRightIcon /></span>
        </div>
      </AnimalCard>
    </Link>
  );
}
