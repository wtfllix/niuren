import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { accountSession } from "@/lib/account-server";
import { communityConfig } from "@/lib/community-sso";
import { CommunityLogin } from "@/components/community-login";

export const metadata: Metadata = { title: "牛棚社区", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function CommunityPage() {
  const config = communityConfig();
  if (!config) return <div className="shell"><h1>牛棚社区</h1><p>社区还在准备中。</p></div>;
  if (await accountSession(await headers())) redirect(`${config.origin}/api/niuren/start`);
  return <CommunityLogin />;
}
