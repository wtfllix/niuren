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
  const toolMode = studioMode || companionMode || gameMode;
  return <>
    {toolMode ? null : header}
    <main id="main-content" className={`site-main${studioMode ? " is-studio-workspace" : ""}${companionMode ? " is-companion-workspace" : ""}`}>
      {toolMode ? null : decorations}
      {children}
    </main>
    {toolMode ? null : music}
    {toolMode ? null : footer}
  </>;
}
