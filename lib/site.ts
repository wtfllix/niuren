import { copy } from "@/lib/copy";

const configuredUrl = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";

export const siteConfig = {
  name: copy.site.name,
  shortName: copy.site.name,
  streamer: copy.site.streamer,
  description: copy.site.description,
  url: configuredUrl.replace(/\/$/, ""),
  correctionUrl: process.env.NEXT_PUBLIC_CORRECTION_URL,
};
