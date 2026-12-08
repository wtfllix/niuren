"use client";

import { usePathname } from "next/navigation";
import { RouteTransitionHost } from "@/components/route-transition/route-transition-host";

export function SiteShell({
  children,
  header,
  decorations,
  music,
  footer,
  siteEffects,
}: {
  children: React.ReactNode;
  header: React.ReactNode;
  decorations: React.ReactNode;
  music: React.ReactNode;
  footer: React.ReactNode;
  siteEffects: React.ReactNode;
}) {
  const pathname = usePathname();
  const studioMode = pathname.startsWith("/danmu/studio");
  const auditMode = pathname === "/danmu/audit" || pathname.startsWith("/danmu/audit/");
  const companionMode = pathname === "/companion";
  const gameMode = pathname === "/games/merge-calf";
  const toolMode = studioMode || companionMode || auditMode || gameMode || pathname === "/design-lab" || pathname.startsWith("/design-lab/");
  // Brand V1 共享主题作用于主站页面：管理后台与独立工具工作台除外。
  // homeBrandScope 只保留给首页专属内容（轮播、时间轴、首页字体排版）；
  // brandScope 负责共享 Header、导航、签到、音乐与基础材质。
  // 两种属性都保持同一元素类型、只切换属性，避免跨页面导航时重新挂载
  // Header、播放器或页面内容（否则访客/签到/社区请求会重复触发）。
  const homeBrandMode = pathname === "/";
  const homeBrandScope = homeBrandMode ? "v1" : undefined;
  const journeyBrandScope = pathname === "/journey" ? "v1" : undefined;
  const brandMode = !toolMode && !pathname.startsWith("/manage");
  const brandScope = brandMode ? "v1" : undefined;
  return <>
    {toolMode ? null : <div data-rt-header-slot data-niu-brand={brandScope} data-niu-home={homeBrandScope} data-niu-journey={journeyBrandScope}>{header}</div>}
    <main id="main-content" data-niu-brand={brandScope} data-niu-home={homeBrandScope} data-niu-journey={journeyBrandScope} className={`site-main${studioMode ? " is-studio-workspace" : ""}${companionMode ? " is-companion-workspace" : ""}${auditMode ? " is-audit-workspace" : ""}`}>
      {toolMode ? null : decorations}
      <RouteTransitionHost>{children}</RouteTransitionHost>
    </main>
    {/* 音乐播放器与 Header 使用同一作用域包裹：元素类型保持不变，仅切换属性，
        避免首页与其他页面之间导航时重新挂载播放器或中断播放状态。 */}
    {toolMode ? null : <div data-niu-brand={brandScope} data-niu-home={homeBrandScope} data-niu-journey={journeyBrandScope}>{music}</div>}
    {toolMode ? null : <div data-rt-footer-slot data-niu-brand={brandScope} data-niu-home={homeBrandScope} data-niu-journey={journeyBrandScope}>{footer}</div>}
    {auditMode ? null : siteEffects}
  </>;
}
