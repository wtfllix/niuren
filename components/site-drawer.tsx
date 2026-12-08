"use client";

import Link from "next/link";
import { createPortal } from "react-dom";
import { useEffect, useRef, useState } from "react";
import { BookOpen, ChevronDown, Compass, Film, Home, MessageCircle, MoreHorizontal, Radio, Wrench, X } from "lucide-react";
import { isCurrentPath, menuForPath, menus, type MenuName, type NavigationItem } from "@/components/site-navigation";

const icons: Record<MenuName, typeof MessageCircle> = { interaction: MessageCircle, danmu: Radio, tools: Wrench, more: MoreHorizontal };
function DrawerLink({ item, pathname, onNavigate }: { item: NavigationItem; pathname: string; onNavigate: () => void }) {
  const current = item.kind !== "external" && isCurrentPath(pathname, item.href, item.exact);
  const className = `site-drawer-link is-${item.kind}${current ? " is-current" : ""}`;
  if (item.kind === "external") return <a className={className} href={item.href} target="_blank" rel="noopener noreferrer" onClick={onNavigate}>{item.label}<span aria-hidden="true">↗</span></a>;
  return <Link className={className} href={item.href} aria-current={current ? "page" : undefined} onClick={onNavigate}>{item.label}</Link>;
}

export function SiteDrawer({ open, pathname, communityEnabled, onClose }: { open: boolean; pathname: string; communityEnabled: boolean; onClose: (restoreFocus?: boolean) => void }) {
  const [mounted, setMounted] = useState(open);
  const [visible, setVisible] = useState(open);
  const [expanded, setExpanded] = useState<MenuName | null>(null);
  const drawerRef = useRef<HTMLElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const previousOverflowRef = useRef("");

  useEffect(() => {
    if (open) {
      const openFrame = requestAnimationFrame(() => {
        setMounted(true);
        setExpanded(menuForPath(pathname));
        requestAnimationFrame(() => setVisible(true));
      });
      previousOverflowRef.current = document.body.style.overflow;
      document.body.style.overflow = "hidden";
      return () => {
        cancelAnimationFrame(openFrame);
        if (document.body.style.overflow === "hidden") document.body.style.overflow = previousOverflowRef.current;
      };
    }
    const closeFrame = window.setTimeout(() => {
      setVisible(false);
      setExpanded(null);
    }, 0);
    const timer = window.setTimeout(() => setMounted(false), 220);
    return () => { window.clearTimeout(closeFrame); window.clearTimeout(timer); };
  }, [open, pathname]);

  useEffect(() => {
    if (!open || !mounted) return;
    const focusFrame = requestAnimationFrame(() => closeRef.current?.focus());
    return () => cancelAnimationFrame(focusFrame);
  }, [open, mounted]);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") { event.preventDefault(); onClose(true); return; }
      if (event.key !== "Tab") return;
      const focusable = Array.from(drawerRef.current?.querySelectorAll<HTMLElement>('button:not([disabled]), a[href]') ?? []);
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!mounted || typeof document === "undefined") return null;
  const drawer = <div className={`site-drawer-layer${visible ? " is-visible" : ""}`} data-niu-brand="v1">
    <button className="site-drawer-backdrop" type="button" aria-label="关闭导航遮罩" onClick={() => onClose(true)} />
    <aside ref={drawerRef} id="site-drawer" className="site-drawer" role="dialog" aria-modal="true" aria-labelledby="site-drawer-title">
      <header className="site-drawer-header">
        <div className="site-drawer-brand"><span className="site-drawer-mark" aria-hidden="true">牛</span><div><strong id="site-drawer-title">牛棚导航</strong><small>今天想去哪里逛逛？</small></div></div>
        <button ref={closeRef} className="site-drawer-close" type="button" aria-label="关闭导航" onClick={() => onClose(true)}><X size={20} aria-hidden="true" /></button>
      </header>
      <div className="site-drawer-scroll">
        <section className="site-drawer-group" aria-labelledby="site-drawer-common"><h2 id="site-drawer-common">常用入口</h2>
          <Link className={`site-drawer-link site-drawer-common-link${pathname === "/" ? " is-current" : ""}`} href="/" aria-current={pathname === "/" ? "page" : undefined} onClick={() => onClose(false)}><Home size={17} aria-hidden="true" />主页</Link>
          <Link className={`site-drawer-link site-drawer-common-link${isCurrentPath(pathname, "/journey") ? " is-current" : ""}`} href="/journey" aria-current={isCurrentPath(pathname, "/journey") ? "page" : undefined} onClick={() => onClose(false)}><Compass size={17} aria-hidden="true" />户外回忆</Link>
          <Link className={`site-drawer-link site-drawer-common-link${isCurrentPath(pathname, "/cinema") ? " is-current" : ""}`} href="/cinema" aria-current={isCurrentPath(pathname, "/cinema") ? "page" : undefined} onClick={() => onClose(false)}><Film size={17} aria-hidden="true" />牛棚放映厅</Link>
          {communityEnabled && <Link className={`site-drawer-link site-drawer-common-link${pathname === "/community" ? " is-current" : ""}`} href="/community" aria-current={pathname === "/community" ? "page" : undefined} onClick={() => onClose(false)}><BookOpen size={17} aria-hidden="true" />小牛书入口</Link>}
        </section>
        <section className="site-drawer-group" aria-labelledby="site-drawer-features"><h2 id="site-drawer-features">功能分类</h2>
          <div className="site-drawer-categories">{menus.map((menu) => {
            const Icon = icons[menu.name];
            const isExpanded = expanded === menu.name;
            const current = menu.items.some((item) => item.kind !== "external" && isCurrentPath(pathname, item.href, item.exact));
            const panelId = `site-drawer-panel-${menu.name}`;
            return <div className={`site-drawer-category${isExpanded ? " is-expanded" : ""}`} key={menu.name}>
              <button className={`site-drawer-category-trigger${current ? " is-current" : ""}`} type="button" aria-expanded={isExpanded} aria-controls={panelId} onClick={() => setExpanded(isExpanded ? null : menu.name)}><Icon size={18} strokeWidth={1.9} aria-hidden="true" /><span>{menu.label}</span><ChevronDown className="site-drawer-chevron" size={17} aria-hidden="true" /></button>
              <div className="site-drawer-submenu" id={panelId} role="region" aria-label={`${menu.label}菜单`} hidden={!isExpanded}>{menu.items.map((item) => <DrawerLink item={item} pathname={pathname} onNavigate={() => onClose(false)} key={item.href} />)}</div>
            </div>;
          })}</div>
        </section>
      </div>
    </aside>
  </div>;
  return createPortal(drawer, document.body);
}
