"use client";

import { useEffect, useId, useRef, type KeyboardEvent } from "react";
import { Check, ChevronDown, Leaf, X } from "lucide-react";
import { BrandButton } from "./primitives";
import styles from "./day-experience.module.css";

/** SiteNavigation owns real routes and a status fetch; this local menu has neither.
 * Shares the lab's material/button layer, with the menu keyboard contract added here. */
export function DayDropdown({ label, items, open, active, selected, onOpen, onSelect }: {
  label: string; items: string[]; open: boolean; active: boolean; selected: string;
  onOpen: (value: boolean) => void; onSelect: (value: string) => void;
}) {
  const id = useId();
  const wrap = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const initial = useRef<"first" | "last" | "selected">("selected");
  const close = (restore: boolean) => {
    onOpen(false);
    if (restore) requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true }));
  };
  useEffect(() => {
    if (!open) return;
    const buttons = Array.from(menu.current?.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]') ?? []);
    const index = initial.current === "last" ? buttons.length - 1 : initial.current === "first" ? 0 : Math.max(0, items.indexOf(selected));
    buttons[index]?.focus({ preventScroll: true });
    const outside = (event: PointerEvent) => { if (!wrap.current?.contains(event.target as Node)) onOpen(false); };
    document.addEventListener("pointerdown", outside);
    const mobile = matchMedia("(max-width: 760px)");
    const previousOverflow = document.body.style.overflow;
    const position = () => {
      const box = popup.current, button = trigger.current;
      if (!box || !button) return;
      const anchor = button.getBoundingClientRect();
      const flip = !mobile.matches && anchor.bottom + 10 + box.offsetHeight > innerHeight - 12 && anchor.top > box.offsetHeight + 12;
      box.dataset.side = flip ? "above" : "below";
    };
    const lock = () => { document.body.style.overflow = mobile.matches ? "hidden" : previousOverflow; position(); };
    lock(); mobile.addEventListener("change", lock); window.addEventListener("resize", position);
    return () => { document.removeEventListener("pointerdown", outside); mobile.removeEventListener("change", lock); window.removeEventListener("resize", position); document.body.style.overflow = previousOverflow; };
  }, [open, items, selected, onOpen]);
  const keyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape" && open) { event.preventDefault(); event.stopPropagation(); close(true); return; }
    if (event.key === "Tab" && open) {
      event.preventDefault();
      const targets = Array.from(document.querySelectorAll<HTMLElement>('button:not([disabled]):not([tabindex="-1"]), a[href], input:not([disabled]), select:not([disabled]), [tabindex="0"]')).filter(element => element.getClientRects().length > 0);
      const index = targets.indexOf(trigger.current!);
      const target = event.shiftKey ? trigger.current : targets[index + 1];
      onOpen(false);
      requestAnimationFrame(() => target?.focus());
      return;
    }
    if (!open) return;
    const buttons = Array.from(menu.current?.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]') ?? []);
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const next = event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1 : event.key === "ArrowDown" ? (index + 1) % buttons.length : event.key === "ArrowUp" ? (index - 1 + buttons.length) % buttons.length : -1;
    if (next >= 0) { event.preventDefault(); buttons[next]?.focus(); }
  };
  return <div ref={wrap} className={styles.menuWrap} data-day-menu={label} onKeyDown={keyDown} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) onOpen(false); }}>
    <BrandButton ref={trigger} material={active ? "forest" : "cream"} variant={active ? "primary" : "secondary"} aria-current={active ? "page" : undefined} aria-haspopup="menu" aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => { initial.current = "selected"; onOpen(!open); }} onKeyDown={event => {
      if (event.key === "ArrowDown" || event.key === "ArrowUp") { event.preventDefault(); initial.current = event.key === "ArrowUp" ? "last" : "first"; onOpen(true); }
    }}>{label}<ChevronDown size={14} aria-hidden="true" /></BrandButton>
    {open && <button type="button" tabIndex={-1} className={styles.menuBackdrop} aria-label={`收起${label}体验菜单`} onClick={() => close(true)} />}
    <div ref={popup} hidden={!open} className={styles.dropdown} data-day-popup={label} data-material="cream" data-elevation="floating">
      <div className={styles.menuSheetHeader}><strong>{label}</strong><button type="button" tabIndex={-1} className={styles.menuClose} aria-label={`关闭${label}体验菜单`} onClick={() => close(true)}><X size={18} aria-hidden="true" /></button></div>
      <div ref={menu} id={id} role="menu" aria-label={`${label}体验菜单`}>
      <span className={styles.menuCaption}>在牛棚，找到你的小角落</span>
      {items.map(item => <button key={item} type="button" role="menuitemradio" aria-checked={selected === item} tabIndex={-1} onClick={() => { onSelect(item); close(true); }}><Leaf size={15} aria-hidden="true" /><span>{item}</span>{selected === item && <Check size={15} aria-hidden="true" />}</button>)}
      </div>
    </div>
  </div>;
}
