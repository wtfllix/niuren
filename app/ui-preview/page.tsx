import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AnimalSsrProbe } from "@/components/ui/animal-ssr-probe";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "UI 技术验证",
  robots: { index: false, follow: false },
};

export default function UiPreviewPage() {
  if (process.env.NODE_ENV === "production" && process.env.ENABLE_UI_PREVIEW !== "1") notFound();

  return (
    <div className="shell page-shell ui-preview">
      <h1>animal-island-ui 技术验证</h1>
      <p>用于确认客户端边界、Modal/Drawer 的 SSR 方案和基础控件加载。不在导航中。</p>
      <AnimalSsrProbe />
    </div>
  );
}
