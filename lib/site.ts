import { copy } from "@/lib/copy";

function siteUrl() {
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (!configured) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("生产构建必须设置 NEXT_PUBLIC_SITE_URL。");
    }
    return "http://localhost:3000";
  }

  const url = new URL(configured);
  if (
    process.env.NODE_ENV === "production"
    && (url.protocol !== "https:" || url.hostname === "localhost" || url.hostname === "127.0.0.1")
  ) {
    throw new Error("生产环境的 NEXT_PUBLIC_SITE_URL 必须是公网 HTTPS 地址。");
  }
  return url.toString().replace(/\/$/, "");
}

const configuredUrl = siteUrl();

export const siteConfig = {
  name: copy.site.name,
  shortName: copy.site.name,
  streamer: copy.site.streamer,
  description: copy.site.description,
  url: configuredUrl,
  correctionUrl: process.env.NEXT_PUBLIC_CORRECTION_URL,
};
