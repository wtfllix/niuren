import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { StreamerConsole } from "@/components/streamer-console";
import { createStudioDemoState } from "@/lib/danmu/studio-demo";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "主播工作台演示",
  robots: { index: false, follow: false },
};

export default function StreamerStudioDemoPage() {
  if (process.env.NODE_ENV !== "development") notFound();
  return <div className="studio-page is-demo"><StreamerConsole demoSeed={createStudioDemoState()} /></div>;
}
