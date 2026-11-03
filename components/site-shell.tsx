"use client";

import { usePathname } from "next/navigation";

export function SiteShell({
  children,
  header,
  decorations,
  music,
  footer,
}: {
  children: React.ReactNode;
  header: React.ReactNode;
  decorations: React.ReactNode;
  music: React.ReactNode;
  footer: React.ReactNode;
}) {
  const pathname = usePathname();
  const studioMode = pathname.startsWith("/danmu/studio");
  const companionMode = pathname === "/companion";
  const gameMode = pathname === "/games/merge-calf";
  const toolMode = studioMode || companionMode || gameMode || pathname === "/design-lab" || pathname.startsWith("/design-lab/");
  // Brand V1 视觉只作用于正式首页：Header 与 main 在首页携带同一作用域属性，
  // 其他页面不带该属性，继续使用原有视觉。两端都保持同一元素类型，只切换属性，
  // 避免在首页与其他页面之间导航时重新挂载 Header 或页面内容
  // （否则 VisitorBanner / SiteNavigation / AccountEntry 会在每次跳转时重复发起请求）。
  const homeBrandMode = pathname === "/";
  const homeBrandScope = homeBrandMode ? "v1" : undefined;
  return <>
    {toolMode ? null : <div data-niu-home={homeBrandScope}>{header}</div>}
    <main id="main-content" data-niu-home={homeBrandScope} className={`site-main${studioMode ? " is-studio-workspace" : ""}${companionMode ? " is-companion-workspace" : ""}`}>
      {toolMode ? null : decorations}
      {children}
    </main>
    {toolMode ? null : music}
    {toolMode ? null : footer}
  </>;
}
