import type { Metadata } from "next";
import { Noto_Sans_SC } from "next/font/google";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { getCommentAdminIdentity } from "@/lib/comment-admin";
import { ManageNav } from "@/components/manage-nav";
import { CompanionManager } from "@/components/companion/companion-manager";
import "../../companion/companion.css";
import "./manager.css";
export const dynamic = "force-dynamic";
const managerFont = Noto_Sans_SC({ display: "swap", preload: false });
export const metadata: Metadata = { title: "公仔商店管理", robots: { index: false, follow: false } };
export default async function CompanionManagePage() {
  if (!await getCommentAdminIdentity(await headers())) notFound();
  return <div className={`shell manager-page companion-manager-page ${managerFont.className}`}><header className="manager-heading"><p>COMPANION STORE</p><h1>公仔商店</h1><ManageNav active="companions" /></header><CompanionManager /></div>;
}
