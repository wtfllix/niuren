import type { MetadataRoute } from "next";
import { people } from "@/lib/content";
import { siteConfig } from "@/lib/site";

function latestPersonDate(person: (typeof people)[number]) {
  return [person.firstSeen, ...person.videos.map((video) => video.date)].sort().at(-1) ?? person.firstSeen;
}

export default function sitemap(): MetadataRoute.Sitemap {
  const latestDate = people.map(latestPersonDate).sort().at(-1) ?? "2024-01-01";
  return [
    { url: siteConfig.url, lastModified: latestDate, changeFrequency: "weekly", priority: 1 },
    { url: `${siteConfig.url}/people`, lastModified: latestDate, changeFrequency: "weekly", priority: 0.8 },
    { url: `${siteConfig.url}/cinema`, changeFrequency: "daily", priority: 0.8 },
    { url: `${siteConfig.url}/ranking`, lastModified: latestDate, changeFrequency: "monthly", priority: 0.7 },
    { url: `${siteConfig.url}/stats`, lastModified: latestDate, changeFrequency: "daily", priority: 0.7 },
    { url: `${siteConfig.url}/say`, changeFrequency: "daily", priority: 0.7 },
    { url: `${siteConfig.url}/map`, changeFrequency: "monthly", priority: 0.7 },
    { url: `${siteConfig.url}/danmu/hot`, changeFrequency: "daily", priority: 0.7 },
    { url: `${siteConfig.url}/games/shanghai-2026-group`, changeFrequency: "daily", priority: 0.8 },
    { url: `${siteConfig.url}/games/shanghai-2026-playoffs`, changeFrequency: "daily", priority: 0.8 },
    { url: `${siteConfig.url}/privacy`, changeFrequency: "yearly", priority: 0.2 },
    ...people.map((person) => ({
      url: `${siteConfig.url}/people/${person.slug}`,
      lastModified: latestPersonDate(person),
      changeFrequency: "monthly" as const,
      priority: 0.7,
    })),
  ];
}
