"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Menu, Sprout, X } from "lucide-react";
import { ManageNav } from "@/components/manage-nav";

export function ManageShell({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const drawerRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!open) return;
    const previousOverflow = document.body.style.overflow;
    const trigger = triggerRef.current;
    document.body.style.overflow = "hidden";
    const focusableSelector = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
    const frame = window.requestAnimationFrame(() => drawerRef.current?.querySelector<HTMLElement>(focusableSelector)?.focus());
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setOpen(false);
        return;
      }
      if (event.key !== "Tab") return;
      const focusable = Array.from(drawerRef.current?.querySelectorAll<HTMLElement>(focusableSelector) ?? []);
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      window.cancelAnimationFrame(frame);
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", handleKeyDown);
      trigger?.focus();
    };
  }, [open]);

  return (
    <div data-niu-manage="v1">
      <div className="manage-root">
        <aside ref={drawerRef} id="manage-navigation" className={`manage-sidebar-shell${open ? " is-open" : ""}`} aria-label="后台导航">
          <header className="manage-brand">
            <span aria-hidden="true"><Sprout size={23} /></span>
            <div><strong>三千牛棚</strong><small>后台工作台</small></div>
            <button className="manage-drawer-close" type="button" aria-label="关闭导航" onClick={() => setOpen(false)}><X size={20} /></button>
          </header>
          <div className="manage-mode">
            <i aria-hidden="true" />
            <span>{process.env.NODE_ENV === "development" ? "本地内容维护模式" : "线上运营模式"}</span>
          </div>
          <ManageNav onNavigate={() => setOpen(false)} />
          <footer className="manage-sidebar-footer">
            <Link href="/">返回前台</Link>
            <small>内容保存到本地文件，部署后才会更新线上。</small>
          </footer>
        </aside>
        {open ? <button className="manage-drawer-backdrop" type="button" aria-label="关闭导航" onClick={() => setOpen(false)} /> : null}
        <div className="manage-main-column">
          <div className="manage-mobile-bar">
            <button ref={triggerRef} type="button" aria-expanded={open} aria-controls="manage-navigation" onClick={() => setOpen(true)}>
              <Menu size={20} aria-hidden="true" />
              <span>后台导航</span>
            </button>
            <strong>三千牛棚 · 工作台</strong>
          </div>
          <main className="manage-workspace">{children}</main>
        </div>
      </div>
    </div>
  );
}
