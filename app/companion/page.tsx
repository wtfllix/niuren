import type { Metadata, Viewport } from "next";
import { Noto_Sans_SC } from "next/font/google";
import { CompanionExperience } from "@/components/companion/companion-experience";
import { CompanionDemo } from "@/components/companion/companion-demo";
import { CompanionThemeScope } from "@/components/companion/companion-theme-scope";
import { companionThemeBootstrap } from "@/components/companion/companion-theme";
import { readCatalog } from "@/lib/companions/catalog";
import "./companion.css";

const companionFont = Noto_Sans_SC({ display: "swap", preload: false });

export const metadata: Metadata = {
  title: "直播伴侣",
  description: "随直播，一起待一会儿。复制热门弹幕，记录三千牛棚的陪伴时光。",
  alternates: { canonical: "/companion" },
};
export const viewport: Viewport = {
  themeColor: [{ media: "(prefers-color-scheme: light)", color: "#f5f7f3" }, { media: "(prefers-color-scheme: dark)", color: "#172b24" }],
  colorScheme: "light dark",
};

export default async function CompanionPage({ searchParams }: { searchParams: Promise<{ preview?: string | string[]; checkin?: string | string[]; store?: string | string[]; companion?: string | string[] }> }) {
  const options = await searchParams;
  const previewOptions = process.env.NODE_ENV === "development" ? options : undefined;
  const preview = previewOptions?.preview === "1";
  const initialCompanion = preview && typeof previewOptions.companion === "string"
    ? (await readCatalog()).products.find((product) => product.id === previewOptions.companion && product.status === "published")
    : undefined;
  return <CompanionThemeScope className={companionFont.className}>
    <style>{`:root:has(.companion-theme) { --companion-font-family: ${companionFont.style.fontFamily}; }`}</style>
    <script id="companion-theme-init" dangerouslySetInnerHTML={{ __html: companionThemeBootstrap }} />
    {preview ? <CompanionDemo key={initialCompanion?.id ?? "default"} initialCompanion={initialCompanion} checkinPreview={previewOptions?.checkin === "1"} /> : <CompanionExperience initialStore={options.store === "1"} />}
  </CompanionThemeScope>;
}
