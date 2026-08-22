import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeftIcon, ArrowUpRightIcon, PlayIcon } from "@/components/icons";
import { JsonLd } from "@/components/json-ld";
import { SocialLinks } from "@/components/social-links";
import { formatDate, getPerson, people } from "@/lib/content";
import { siteConfig } from "@/lib/site";
import { copy } from "@/lib/copy";

type PageProps = { params: Promise<{ slug: string }> };

export function generateStaticParams() {
  return people.map((person) => ({ slug: person.slug }));
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const person = getPerson(slug);
  if (!person) return {};
  const path = `/people/${person.slug}`;

  return {
    title: `${person.name}${copy.seo.personTitleSuffix}`,
    description: `${person.summary} ${copy.seo.personDescriptionSuffix}`,
    alternates: { canonical: path },
    openGraph: {
      type: "profile",
      title: `${person.name}${copy.seo.personTitleSuffix}｜${siteConfig.name}`,
      description: person.summary,
      url: path,
      images: [{ url: person.coverImage ?? person.timelinePhoto, alt: `${person.name}${copy.seo.personTitleSuffix}` }],
    },
  };
}

export default async function PersonPage({ params }: PageProps) {
  const { slug } = await params;
  const person = getPerson(slug);
  if (!person) notFound();
  const sortedVideos = [...person.videos].sort((a, b) => a.date.localeCompare(b.date));

  return (
    <article className="shell">
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "ProfilePage",
          name: `${person.name}${copy.seo.personTitleSuffix}`,
          url: `${siteConfig.url}/people/${person.slug}`,
          dateCreated: person.firstSeen,
          mainEntity: {
            "@type": "Person",
            name: person.name,
            alternateName: person.aliases,
            description: person.summary,
          },
        }}
      />
      <Link href="/" className="back-link"><ArrowLeftIcon /> {copy.person.backButton}</Link>

      {person.isDemo ? (
        <div className="person-demo-banner"><strong>{copy.demoNotice.personBadge}</strong><span>{copy.demoNotice.personDescription}</span></div>
      ) : null}

      <header className="person-hero">
        <div className="person-photo-wrap">
          <div className="person-photo">
            <Image
              src={person.coverImage ?? person.timelinePhoto}
              alt={`${person.name}${copy.accessibility.photoAltSuffix}${person.isDemo ? copy.accessibility.demoPhotoSuffix : ""}`}
              fill
              priority
              sizes="(max-width: 800px) 90vw, 48vw"
            />
          </div>
          <span className="photo-note">{copy.person.photoPrefix} / {person.firstSeen.replaceAll("-", ".")}</span>
        </div>
        <div className="person-intro">
          <p className="eyebrow">{copy.person.eyebrowPrefix} · {person.firstSeen.replaceAll("-", ".")}</p>
          <h1>{person.name}</h1>
          {person.aliases.length ? <p className="aliases">{copy.person.aliasesPrefix}：{person.aliases.join("、")}</p> : null}
          <p className="person-summary">{person.summary}</p>
          <SocialLinks links={person.socialLinks} />
          <dl className="person-facts">
            <div><dt>{copy.person.factFirstSeen}</dt><dd>{formatDate(person.firstSeen)}</dd></div>
            <div><dt>{copy.person.factVideos}</dt><dd>{person.videos.length} {copy.person.factVideoSuffix}</dd></div>
            <div><dt>{copy.person.factStatus}</dt><dd>{person.isDemo ? copy.person.statusDemo : copy.person.statusActive}</dd></div>
          </dl>
          <div className="card-tags large">{person.tags.map((tag) => <span key={tag}>{tag}</span>)}</div>
        </div>
      </header>

      <div className="person-content-grid">
        <section className="bio-section" aria-labelledby="bio-title">
          <h2 id="bio-title">{copy.person.sourcesTitle}</h2>
          <div className="source-box">
            {person.sources.length ? (
              <ul>
                {person.sources.map((source) => (
                  <li key={`${source.label}-${source.url ?? "none"}`}>
                    {source.url ? <a href={source.url} target="_blank" rel="noopener noreferrer">{source.label} <ArrowUpRightIcon /></a> : source.label}
                  </li>
                ))}
              </ul>
            ) : <p>{copy.person.sourcesPending}</p>}
          </div>
        </section>

        <section className="video-section" aria-labelledby="videos-title">
          <div className="video-heading">
            <div><p className="section-number">{copy.person.videosKicker}</p><h2 id="videos-title">{copy.person.videosTitle}</h2></div>
            <span>{copy.person.videoCountPrefix} {sortedVideos.length} {copy.person.videoCountSuffix}</span>
          </div>
          {sortedVideos.length ? (
            <ol className="video-list">
              {sortedVideos.map((video, index) => (
                <li key={video.id}>
                  <div className="video-cover">
                    {video.coverImage ? (
                      <Image src={video.coverImage} alt={`${video.title}封面`} fill sizes="130px" />
                    ) : <span>{(index + 1).toString().padStart(2, "0")}</span>}
                  </div>
                  <div className="video-copy">
                    <p className="video-date">{formatDate(video.date)} {video.sourceLabel ? `· ${video.sourceLabel}` : ""}</p>
                    <h3>{video.title}</h3>
                    <p>{video.description}</p>
                  </div>
                  <a className="bilibili-link" href={video.bilibiliUrl} target="_blank" rel="noopener noreferrer">
                    <PlayIcon /> <span>{copy.person.bilibiliButton}</span><ArrowUpRightIcon />
                  </a>
                </li>
              ))}
            </ol>
          ) : <div className="empty-videos">{copy.person.videosPending}</div>}
        </section>
      </div>
    </article>
  );
}
