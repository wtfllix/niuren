"use client";

import { useId, useLayoutEffect, useRef, useState, type ButtonHTMLAttributes, type HTMLAttributes, type ReactNode, type Ref } from "react";
import { Info, Check, X } from "lucide-react";
import { AccountDialog } from "@/components/account-controls";
import { useCompanionToastState } from "@/components/companion/companion-toast";
import styles from "./primitives.module.css";
import typeStyles from "./typography.module.css";
import type { TypographyMode } from "./typography-study";

export type Material = "cream" | "sage" | "honey" | "forest";
export type Elevation = "flat" | "raised-1" | "raised-2" | "floating";
export type BrandSettings = { theme: "current" | "brand"; depth: "low" | "medium" | "high"; reduced: boolean };

export function BrandButton({ material = "cream", variant = "secondary", preview, className = "", type = "button", ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { ref?: Ref<HTMLButtonElement>; material?: Material; variant?: "primary" | "secondary" | "ghost"; preview?: "hover" | "pressed" }) {
  return <button {...props} type={type} className={`${styles.button} ${className}`} data-material={material} data-variant={variant} data-elevation={variant === "primary" ? "raised-2" : "raised-1"} data-preview={preview} />;
}

export function BrandSurface({ material = "cream", elevation = "raised-2", className = "", ...props }: HTMLAttributes<HTMLElement> & { material?: Material; elevation?: Elevation }) {
  return <article {...props} className={`${styles.surface} ${className}`} data-material={material} data-elevation={elevation} />;
}

export function BrandTag({ children, tone = "neutral" }: { children: ReactNode; tone?: "neutral" | "success" | "honey" }) {
  return <span className={styles.tag} data-tone={tone}>{children}</span>;
}

export function BrandSwitch({ checked, onChange, label }: { checked: boolean; onChange: (value: boolean) => void; label: string }) {
  return <label className={styles.switchLabel}><input type="checkbox" role="switch" checked={checked} onChange={event => onChange(event.target.checked)} /><span className={styles.switchTrack} aria-hidden="true" /><span>{label}</span></label>;
}

export function BrandTabs({ items, value, onChange, label }: { items: { id: string; label: string; content: ReactNode }[]; value: string; onChange: (id: string) => void; label: string }) {
  const uid = useId();
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  return <div className={styles.tabs}>
    <div role="tablist" aria-label={label} className={styles.tabList} onKeyDown={event => {
      const index = items.findIndex(item => item.id === value);
      const next = event.key === "Home" ? 0 : event.key === "End" ? items.length - 1 : event.key === "ArrowRight" ? (index + 1) % items.length : event.key === "ArrowLeft" ? (index - 1 + items.length) % items.length : -1;
      if (next < 0) return;
      event.preventDefault(); onChange(items[next].id); buttons.current[next]?.focus();
    }}>{items.map((item, index) => <button key={item.id} ref={element => { buttons.current[index] = element; }} type="button" role="tab" id={`${uid}-tab-${item.id}`} aria-controls={`${uid}-panel-${item.id}`} aria-selected={value === item.id} tabIndex={value === item.id ? 0 : -1} onClick={() => onChange(item.id)}>{item.label}</button>)}</div>
    {items.map(item => <div key={item.id} role="tabpanel" id={`${uid}-panel-${item.id}`} aria-labelledby={`${uid}-tab-${item.id}`} tabIndex={0} hidden={value !== item.id} className={styles.tabPanel}>{item.content}</div>)}
  </div>;
}

export function BrandTooltip({ children, content }: { children: ReactNode; content: string }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  return <span className={styles.tooltipWrap} onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)} onKeyDown={event => { if (event.key === "Escape") { event.stopPropagation(); setOpen(false); } }}>
    <button type="button" className={styles.tooltipTrigger} aria-label="查看材质说明" aria-describedby={open ? id : undefined} onFocus={() => setOpen(true)} onBlur={() => setOpen(false)} onClick={event => { if (event.detail > 0) setOpen(true); else setOpen(value => !value); }}><Info size={16} aria-hidden="true" />{children}</button>
    {open && <span role="tooltip" id={id} className={styles.tooltip}>{content}</span>}
  </span>;
}

/** Bridge tokens only onto this portaled AccountDialog; its native top-layer,
 * priority and scroll-lock behavior stay owned by the existing component. */
function DialogTheme({ settings, typography, children }: { settings: BrandSettings; typography: TypographyMode; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current?.closest("dialog");
    if (!dialog) return;
    dialog.classList.add(styles.dialog);
    dialog.classList.toggle(typeStyles.island, typography === "island");
    dialog.dataset.niuType = typography;
    dialog.dataset.niuTheme = settings.theme;
    dialog.dataset.niuDepth = settings.depth;
    dialog.dataset.niuMotion = settings.reduced ? "reduced" : "normal";
    dialog.dataset.material = "cream";
    dialog.dataset.elevation = "floating";
    // Keep a predictable cycle inside this demo, including AccountDialog's header close button.
    const cycleFocus = (event: KeyboardEvent) => {
      if (event.key !== "Tab") return;
      const targets = Array.from(dialog.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex="0"]')).filter(element => element.getClientRects().length > 0);
      const first = targets[0];
      const last = targets[targets.length - 1];
      if (!first) { event.preventDefault(); dialog.focus(); return; }
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    dialog.addEventListener("keydown", cycleFocus);
    return () => {
      dialog.removeEventListener("keydown", cycleFocus);
      dialog.classList.remove(styles.dialog, typeStyles.island);
      for (const name of ["data-niu-type", "data-niu-theme", "data-niu-depth", "data-niu-motion", "data-material", "data-elevation"]) dialog.removeAttribute(name);
    };
  }, [settings.theme, settings.depth, settings.reduced, typography]);
  return <div ref={ref} className={styles.dialogContent}>{children}</div>;
}

export function BrandModal({ settings, typography = "current", title = "给今天留一点好时光", onClose, children }: { settings: BrandSettings; typography?: TypographyMode; title?: string; onClose: () => void; children: ReactNode }) {
  return <AccountDialog title={title} onClose={onClose}><DialogTheme settings={settings} typography={typography}>{children}</DialogTheme></AccountDialog>;
}

export function BrandToast({ title, message, phase, onClose, announce = true }: { title: string; message: string; phase: "enter" | "hold" | "exit"; onClose?: () => void; announce?: boolean }) {
  return <div className={styles.toast} data-material="cream" data-elevation="floating" data-phase={phase} role={announce ? "status" : "group"} aria-label={announce ? undefined : "签到提示"} aria-live={announce ? "polite" : undefined} aria-atomic={announce ? true : undefined}><span className={styles.toastIcon}><Check size={19} aria-hidden="true" /></span><span className={styles.toastCopy}><strong>{title}</strong><span>{message}</span></span>{onClose && <button type="button" className={styles.toastClose} aria-label="关闭签到提示" onClick={onClose}><X size={18} aria-hidden="true" /></button>}</div>;
}

export function BrandNotification() {
  const { snapshot } = useCompanionToastState();
  if (!snapshot.toast) return null;
  return <BrandToast title="一份快乐，已收藏" message={snapshot.toast.message} phase={snapshot.phase} />;
}

export function MaterialBadge({ count }: { count: number }) {
  return <span className={styles.badge} aria-label={`${count} 条新消息`}>{count}</span>;
}

export { styles as brandStyles };
