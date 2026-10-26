import type { Metadata, Viewport } from "next";
import { DEFAULT_PROFILE, profileId } from "@/lib/merge-calf/core/profiles";
import { MergeCalfGame } from "@/components/merge-calf/merge-calf-game";

export const metadata: Metadata = {
  title: "合成大牛崽 · 牛崽玩具箱",
  description: "瞄准、投放，碰一碰就长大。来牛崽玩具箱挑战你的合成纪录。",
  alternates: { canonical: "/games/merge-calf" },
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: "#e5eff5",
  viewportFit: "cover",
};

export default async function MergeCalfPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const experiments = process.env.NODE_ENV !== "production" || process.env.MERGE_CALF_EXPERIMENTS === "true";
  const params = experiments ? await searchParams : {};
  const initialProfile = experiments ? profileId(params.profile) : DEFAULT_PROFILE.id;
  const initialSeed = experiments && typeof params.seed === "string" ? params.seed.trim().slice(0, 128) : "";
  return <MergeCalfGame experiments={experiments} initialProfile={initialProfile} initialSeed={initialSeed} />;
}
