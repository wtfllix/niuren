"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Home, Menu } from "lucide-react";
import { AccountEntry } from "@/components/account-controls";
import { SiteDrawer } from "@/components/site-drawer";
import { copy } from "@/lib/copy";
import { useCommunityEnabled } from "@/lib/use-community-status";

export type NavigationItem = { label: string; href: string; kind: "static" | "interactive" | "external"; exact?: boolean };
export type MenuName = "interaction" | "danmu" | "tools" | "more";

export const homeItem: NavigationItem = { label: copy.navigation.home, href: "/", kind: "static", exact: true };
export const interactionItems: readonly NavigationItem[] = [
  { label: copy.navigation.say, href: "/say", kind: "interactive" },
  { label: "地图", href: "/map", kind: "interactive" },
  { label: copy.navigation.ranking, href: "/ranking", kind: "interactive" },
  { label: "牛知了", href: "/games/swing", kind: "interactive" },
  { label: "合成大牛崽", href: "/games/merge-calf", kind: "interactive" },
  { label: copy.navigation.shanghaiPrediction, href: "/games/shanghai-2026-group", kind: "interactive" },
  { label: "2026上海淘汰赛预测", href: "/games/shanghai-2026-playoffs", kind: "interactive" },
];
export const danmuItems: readonly NavigationItem[] = [
  { label: copy.navigation.danmu, href: "/danmu", kind: "static", exact: true },
  { label: copy.navigation.danmuHot, href: "/danmu/hot", kind: "interactive" },
];
export const toolsItems: readonly NavigationItem[] = [
  { label: "PUBG 工具", href: "/pubg", kind: "static" },
  { label: "直播伴侣", href: "/companion", kind: "interactive" },
];
export const moreItems: readonly NavigationItem[] = [
  { label: copy.navigation.stats, href: "/stats", kind: "static" },
  { label: copy.navigation.calfNote, href: "/calf-note", kind: "static" },
  { label: copy.navigation.liveRoom, href: "https://www.huya.com/116864", kind: "external" },
  { label: copy.navigation.community, href: "https://kook.vip/2LFfNQ", kind: "external" },
];
export const menus: ReadonlyArray<{ name: MenuName; label: string; items: readonly NavigationItem[] }> = [
  { name: "interaction", label: "互动", items: interactionItems },
  { name: "danmu", label: "弹幕", items: danmuItems },
  { name: "tools", label: "工具", items: toolsItems },
  { name: "more", label: "更多", items: moreItems },
];

export function isCurrentPath(pathname: string, href: string, exact = false) {
  if (href === "/" || exact) return pathname === href;
  return pathname === href || pathname.startsWith(`${href}/`);
}
export function menuForPath(pathname: string): MenuName | null {
  return menus.find((menu) => menu.items.some((item) => item.kind !== "external" && isCurrentPath(pathname, item.href, item.exact)))?.name ?? null;
}

export function SiteNavigation() {
  const communityEnabled = useCommunityEnabled();
  const pathname = usePathname();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const close = window.setTimeout(() => setDrawerOpen(false), 0);
    return () => window.clearTimeout(close);
  }, [pathname]);
  function closeDrawer(restoreFocus = true) {
    setDrawerOpen(false);
    if (restoreFocus) window.setTimeout(() => menuButtonRef.current?.focus(), 0);
  }
  return <nav className="main-nav" aria-label={copy.accessibility.mainNavigationLabel}>
    <Link className="nav-bubble nav-home-link" href="/" aria-label={homeItem.label} aria-current={pathname === "/" ? "page" : undefined}><Home size={16} strokeWidth={2} aria-hidden="true" /><span>{homeItem.label}</span></Link>
    {communityEnabled && <Link className="nav-bubble nav-community-link" href="/community" aria-current={pathname === "/community" ? "page" : undefined}>小牛书入口</Link>}
    <button ref={menuButtonRef} className="nav-bubble nav-menu-button" type="button" aria-label="打开牛棚导航" aria-expanded={drawerOpen} aria-controls="site-drawer" onClick={() => setDrawerOpen((open) => !open)}><Menu size={18} strokeWidth={2.2} aria-hidden="true" /><span>菜单</span></button>
    <AccountEntry variant="avatar" />
    <SiteDrawer open={drawerOpen} pathname={pathname} communityEnabled={communityEnabled} onClose={closeDrawer} />
  </nav>;
}
