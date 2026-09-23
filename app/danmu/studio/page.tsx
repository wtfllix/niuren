import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { StreamerConsole } from "@/components/streamer-console";
import { hasStudioSession } from "@/lib/danmu/studio-auth";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "主播工作台",
  description: "直播中的弹幕、礼物和上头条实时工作台。",
  alternates: { canonical: "/danmu/studio" },
  robots: { index: false, follow: false },
};

export default async function StreamerStudioPage() {
  if (!hasStudioSession(await headers())) redirect("/danmu/studio/login");
  return <div className="studio-page"><StreamerConsole /></div>;
}
