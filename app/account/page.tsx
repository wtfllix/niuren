import type { Metadata } from "next";
import { AccountPanel } from "@/components/account-controls";

export const metadata: Metadata = { title: "我的账号", robots: { index: false, follow: false } };

export default function AccountPage() {
  return <div className="shell"><AccountPanel /></div>;
}
