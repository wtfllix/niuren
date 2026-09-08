"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { copy } from "@/lib/copy";

type NavigationItem = {
  label: string;
  shortLabel?: string;
  href: string;
  kind: "static" | "interactive" | "external";
  /** 仅当前路径与 href 完全一致时才高亮（用于存在子路径的父级入口）。 */
  exact?: boolean;
  /** 附加到顶栏链接的类名；移动端顶栏只放单行五列，低频入口借此隐藏并进“更多”。 */
  className?: string;
};

const danmuItem: NavigationItem = {
  label: copy.navigation.danmu,
  shortLabel: "弹幕",
  href: "/danmu",
  kind: "static",
  exact: true,
};
const danmuHotItem: NavigationItem = {
  label: copy.navigation.danmuHot,
  shortLabel: "热榜",
  href: "/danmu/hot",
  kind: "interactive",
  className: "nav-desktop-only",
};

const primaryItems: readonly NavigationItem[] = [
  { label: copy.navigation.home, href: "/", kind: "static" },
  { label: copy.navigation.say, shortLabel: "想说", href: "/say", kind: "interactive" },
  { label: copy.navigation.ranking, shortLabel: "榜单", href: "/ranking", kind: "interactive" },
  danmuItem,
  danmuHotItem,
] as const;

const statsItem: NavigationItem = { label: copy.navigation.stats, href: "/stats", kind: "static" };
const liveRoomItem: NavigationItem = {
  label: copy.navigation.liveRoom,
  href: "https://www.huya.com/116864",
  kind: "external",
};
const communityItem: NavigationItem = {
  label: copy.navigation.community,
  href: "https://kook.vip/2LFfNQ",
  kind: "external",
};

function isCurrentPath(pathname: string, href: string, exact = false) {
  if (href === "/" || exact) return pathname === href;
  return pathname === href || pathname.startsWith(`${href}/`);
}

function NavigationLabel({ item }: { item: NavigationItem }) {
  if (!item.shortLabel) return item.label;
  return (
    <>
      <span className="nav-label-full">{item.label}</span>
      <span className="nav-label-short">{item.shortLabel}</span>
    </>
  );
}

function NavigationLink({
  item,
  pathname,
  className = "",
  onNavigate,
}: {
  item: NavigationItem;
  pathname: string;
  className?: string;
  onNavigate?: () => void;
}) {
  const current = item.kind !== "external" && isCurrentPath(pathname, item.href, item.exact);
  const classes = `nav-bubble is-${item.kind}${current ? " is-current" : ""}${className || item.className ? ` ${[className, item.className].filter(Boolean).join(" ")}` : ""}`;

  if (current) {
    return (
      <span className={classes} aria-current="page" title={item.kind === "interactive" ? "当前互动模块" : "当前浏览页面"}>
        <i aria-hidden="true" />
        <NavigationLabel item={item} />
      </span>
    );
  }

  if (item.kind === "external") {
    return (
      <a className={classes} href={item.href} target="_blank" rel="noopener noreferrer" onClick={onNavigate}>
        <NavigationLabel item={item} />
        <small aria-hidden="true">↗</small>
      </a>
    );
  }

  return (
    <Link className={classes} href={item.href} title={item.kind === "interactive" ? "互动模块" : undefined} onClick={onNavigate}>
      <NavigationLabel item={item} />
    </Link>
  );
}

export function SiteNavigation() {
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  const moreRef = useRef<HTMLDivElement>(null);
  const hoverCloseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const moreIsCurrent = isCurrentPath(pathname, statsItem.href);

  function supportsDesktopHover() {
    return window.matchMedia("(min-width: 761px) and (hover: hover) and (pointer: fine)").matches;
  }

  function clearHoverCloseTimer() {
    if (hoverCloseTimerRef.current === null) return;
    clearTimeout(hoverCloseTimerRef.current);
    hoverCloseTimerRef.current = null;
  }

  function openMenuOnHover() {
    if (!supportsDesktopHover()) return;
    clearHoverCloseTimer();
    setMenuOpen(true);
  }

  function closeMenuOnHover() {
    if (!supportsDesktopHover()) return;
    clearHoverCloseTimer();
    hoverCloseTimerRef.current = setTimeout(() => {
      setMenuOpen(false);
      hoverCloseTimerRef.current = null;
    }, 120);
  }

  useEffect(() => {
    if (!menuOpen) return;

    function closeOnOutsidePointer(event: PointerEvent) {
      if (!moreRef.current?.contains(event.target as Node)) setMenuOpen(false);
    }

    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") setMenuOpen(false);
    }

    document.addEventListener("pointerdown", closeOnOutsidePointer);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsidePointer);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [menuOpen]);

  useEffect(() => () => clearHoverCloseTimer(), []);

  const closeMenu = () => {
    clearHoverCloseTimer();
    setMenuOpen(false);
  };

  return (
    <nav className="main-nav" aria-label={copy.accessibility.mainNavigationLabel}>
      {primaryItems.map((item) => (
        <NavigationLink key={item.href} item={item} pathname={pathname} />
      ))}

      <NavigationLink item={liveRoomItem} pathname={pathname} className="nav-desktop-live" />

      <div
        className={`nav-more${menuOpen ? " is-open" : ""}`}
        ref={moreRef}
        onMouseEnter={openMenuOnHover}
        onMouseLeave={closeMenuOnHover}
      >
        <button
          className={`nav-bubble nav-more-trigger${moreIsCurrent ? " is-current" : ""}`}
          type="button"
          aria-expanded={menuOpen}
          aria-controls="site-navigation-more"
          onClick={() => setMenuOpen((open) => !open)}
        >
          {moreIsCurrent ? <i aria-hidden="true" /> : null}
          更多
          <small aria-hidden="true">⌄</small>
        </button>

        <button className="nav-menu-backdrop" type="button" tabIndex={-1} aria-label="关闭导航菜单" onClick={closeMenu} />
        <section className="nav-more-panel" id="site-navigation-more" aria-label="更多导航">
          <header>
            <div>
              <small>EXPLORE MORE</small>
              <strong>更多去处</strong>
            </div>
            <button type="button" aria-label="关闭导航菜单" onClick={closeMenu}>×</button>
          </header>

          <div className="nav-menu-group nav-menu-mobile-only">
            <span>互动</span>
            {primaryItems.filter((item) => item.kind === "interactive").map((item) => (
              <NavigationLink key={item.href} item={item} pathname={pathname} onNavigate={closeMenu} />
            ))}
          </div>

          <div className="nav-menu-group">
            <span>浏览</span>
            <NavigationLink item={statsItem} pathname={pathname} onNavigate={closeMenu} />
            <div className="nav-menu-mobile-only">
              <NavigationLink item={danmuItem} pathname={pathname} onNavigate={closeMenu} />
            </div>
          </div>

          <div className="nav-menu-group">
            <span>外部链接</span>
            <div className="nav-menu-mobile-only">
              <NavigationLink item={liveRoomItem} pathname={pathname} onNavigate={closeMenu} />
            </div>
            <NavigationLink item={communityItem} pathname={pathname} onNavigate={closeMenu} />
          </div>
        </section>
      </div>
    </nav>
  );
}
