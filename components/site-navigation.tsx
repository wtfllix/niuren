"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ChevronDown, X } from "lucide-react";
import { AccountEntry } from "@/components/account-controls";
import { copy } from "@/lib/copy";

type NavigationItem = {
  label: string;
  href: string;
  kind: "static" | "interactive" | "external";
  exact?: boolean;
};

type MenuName = "interaction" | "danmu" | "tools" | "more";

const homeItem: NavigationItem = { label: copy.navigation.home, href: "/", kind: "static" };
const interactionItems: readonly NavigationItem[] = [
  { label: copy.navigation.say, href: "/say", kind: "interactive" },
  { label: "地图", href: "/map", kind: "interactive" },
  { label: copy.navigation.ranking, href: "/ranking", kind: "interactive" },
  { label: "牛知了", href: "/games/swing", kind: "interactive" },
  { label: "合成大牛崽", href: "/games/merge-calf", kind: "interactive" },
  { label: copy.navigation.shanghaiPrediction, href: "/games/shanghai-2026-group", kind: "interactive" },
  { label: "2026 上海淘汰赛预测", href: "/games/shanghai-2026-playoffs", kind: "interactive" },
];
const danmuItems: readonly NavigationItem[] = [
  { label: copy.navigation.danmu, href: "/danmu", kind: "static", exact: true },
  { label: copy.navigation.danmuHot, href: "/danmu/hot", kind: "interactive" },
];
const toolsItems: readonly NavigationItem[] = [
  { label: "PUBG 工具", href: "/pubg", kind: "static" },
  { label: "直播伴侣", href: "/companion", kind: "interactive" },
];
const moreItems: readonly NavigationItem[] = [
  { label: copy.navigation.stats, href: "/stats", kind: "static" },
  { label: copy.navigation.calfNote, href: "/calf-note", kind: "static" },
  { label: copy.navigation.liveRoom, href: "https://www.huya.com/116864", kind: "external" },
  { label: copy.navigation.community, href: "https://kook.vip/2LFfNQ", kind: "external" },
];

const menus: ReadonlyArray<{ name: MenuName; label: string; eyebrow: string; title: string; items: readonly NavigationItem[] }> = [
  { name: "interaction", label: "互动", eyebrow: "JOIN IN", title: "一起玩", items: interactionItems },
  { name: "danmu", label: "弹幕", eyebrow: "LIVE CHAT", title: "弹幕现场", items: danmuItems },
  { name: "tools", label: "工具", eyebrow: "TOOLS", title: "实用工具", items: toolsItems },
  { name: "more", label: "更多", eyebrow: "EXPLORE", title: "更多去处", items: moreItems },
];

function isCurrentPath(pathname: string, href: string, exact = false) {
  if (href === "/" || exact) return pathname === href;
  return pathname === href || pathname.startsWith(`${href}/`);
}

function NavigationLink({ item, pathname, onNavigate }: { item: NavigationItem; pathname: string; onNavigate?: () => void }) {
  const current = item.kind !== "external" && isCurrentPath(pathname, item.href, item.exact);
  const classes = `nav-bubble is-${item.kind}${current ? " is-current" : ""}`;
  if (current) return <span className={classes} aria-current="page"><i aria-hidden="true" />{item.label}</span>;
  if (item.kind === "external") return <a className={classes} href={item.href} target="_blank" rel="noopener noreferrer" onClick={onNavigate}>{item.label}<small aria-hidden="true">↗</small></a>;
  return <Link className={classes} href={item.href} onClick={onNavigate}>{item.label}</Link>;
}

export function SiteNavigation() {
  const [communityEnabled, setCommunityEnabled] = useState(false);
  const pathname = usePathname();
  const [openMenu, setOpenMenu] = useState<MenuName | null>(null);
  const navRef = useRef<HTMLElement>(null);
  const hoverCloseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/community/status", { signal: controller.signal, cache: "no-store" })
      .then((response) => response.ok ? response.json() : null)
      .then((status) => { if (!controller.signal.aborted) setCommunityEnabled(status?.enabled === true); })
      .catch(() => {});
    return () => controller.abort();
  }, []);

  function supportsDesktopHover() {
    return window.matchMedia("(min-width: 761px) and (hover: hover) and (pointer: fine)").matches;
  }

  function clearHoverCloseTimer() {
    if (hoverCloseTimerRef.current === null) return;
    clearTimeout(hoverCloseTimerRef.current);
    hoverCloseTimerRef.current = null;
  }

  function openMenuOnHover(menuName: MenuName) {
    if (!supportsDesktopHover()) return;
    clearHoverCloseTimer();
    setOpenMenu(menuName);
  }

  function closeMenuOnHover() {
    if (!supportsDesktopHover()) return;
    clearHoverCloseTimer();
    hoverCloseTimerRef.current = setTimeout(() => {
      setOpenMenu(null);
      hoverCloseTimerRef.current = null;
    }, 120);
  }

  function closeMenuAndRestoreFocus() {
    const trigger = navRef.current?.querySelector<HTMLButtonElement>(".nav-menu.is-open .nav-menu-trigger");
    setOpenMenu(null);
    trigger?.focus();
  }

  useEffect(() => {
    if (!openMenu) return;
    function closeOnOutsidePointer(event: PointerEvent) {
      if (!navRef.current?.contains(event.target as Node)) setOpenMenu(null);
    }
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      // 关闭后把焦点交还给触发按钮，键盘用户不会落在已隐藏的面板里。
      const trigger = navRef.current?.querySelector<HTMLButtonElement>(".nav-menu.is-open .nav-menu-trigger");
      setOpenMenu(null);
      trigger?.focus();
    }
    document.addEventListener("pointerdown", closeOnOutsidePointer);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsidePointer);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [openMenu]);

  // 移动端底部菜单打开时锁定页面滚动，关闭或卸载时恢复原值。
  useEffect(() => {
    if (!openMenu) return;
    if (!window.matchMedia("(max-width: 760px)").matches) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [openMenu]);

  useEffect(() => () => clearHoverCloseTimer(), []);

  return (
    <nav ref={navRef} className="main-nav" aria-label={copy.accessibility.mainNavigationLabel}>
      <NavigationLink item={homeItem} pathname={pathname} />
      {communityEnabled && <NavigationLink item={{ label: "小牛书入口", href: "/community", kind: "interactive" }} pathname={pathname} />}
      {menus.map((menu) => {
        const isOpen = openMenu === menu.name;
        const isCurrent = menu.items.some((item) => item.kind !== "external" && isCurrentPath(pathname, item.href, item.exact));
        const panelId = `site-navigation-${menu.name}`;
        return <div
          className={`nav-menu${isOpen ? " is-open" : ""}`}
          key={menu.name}
          onMouseEnter={() => openMenuOnHover(menu.name)}
          onMouseLeave={closeMenuOnHover}
        >
          <button className={`nav-bubble nav-menu-trigger${isCurrent ? " is-current" : ""}`} type="button" aria-haspopup="menu" aria-expanded={isOpen} aria-controls={panelId} onClick={() => setOpenMenu(isOpen ? null : menu.name)}>
            {isCurrent ? <i aria-hidden="true" /> : null}{menu.label}<ChevronDown className="nav-menu-chevron" size={14} strokeWidth={2.2} aria-hidden="true" />
          </button>
          <button className="nav-menu-backdrop" type="button" tabIndex={-1} aria-label="关闭导航菜单" onClick={closeMenuAndRestoreFocus} />
          <section className="nav-menu-panel" id={panelId} aria-label={`${menu.label}菜单`}>
            <header><div><small>{menu.eyebrow}</small><strong>{menu.title}</strong></div><button type="button" aria-label="关闭导航菜单" title="关闭" onClick={closeMenuAndRestoreFocus}><X size={17} /></button></header>
            <div className="nav-menu-links">{menu.items.map((item) => <NavigationLink key={item.href} item={item} pathname={pathname} onNavigate={() => setOpenMenu(null)} />)}</div>
          </section>
        </div>;
      })}
      <AccountEntry variant="avatar" />
    </nav>
  );
}
