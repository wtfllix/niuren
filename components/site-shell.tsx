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
  const studioMode = usePathname().startsWith("/danmu/studio");
  return <>
    {studioMode ? null : header}
    <main id="main-content" className={`site-main${studioMode ? " is-studio-workspace" : ""}`}>
      {studioMode ? null : decorations}
      {children}
    </main>
    {studioMode ? null : music}
    {studioMode ? null : footer}
  </>;
}
