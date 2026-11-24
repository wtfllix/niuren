import type { Metadata } from "next";
import "./audit.css";

export const metadata: Metadata = {
  title: { absolute: "三千牛棚 · 弹幕审计" },
  referrer: "no-referrer",
  robots: { index: false, follow: false },
};

export default function AuditLayout({ children }: { children: React.ReactNode }) {
  return children;
}
