"use client";

import { createContext, useContext, useSyncExternalStore, type ReactNode } from "react";
import { Moon, Sun } from "lucide-react";
import { COMPANION_THEME_STORAGE_KEY, resolveCompanionTheme, type CompanionTheme } from "./companion-theme";

const changeEvent = "companion-theme-change";
// Retain a manual choice for this tab even when browser storage is unavailable.
let tabChoice: CompanionTheme | null = null;
const ThemeContext = createContext<CompanionTheme>("dark");

function getSnapshot(): CompanionTheme {
  if (tabChoice) return tabChoice;
  let saved: unknown;
  try { saved = localStorage.getItem(COMPANION_THEME_STORAGE_KEY); } catch {}
  return resolveCompanionTheme(saved, matchMedia("(prefers-color-scheme: dark)").matches);
}

function getServerSnapshot(): CompanionTheme { return "dark"; }

function subscribe(onChange: () => void) {
  const media = matchMedia("(prefers-color-scheme: dark)");
  const onStorage = (event: StorageEvent) => {
    if (event.key !== null && event.key !== COMPANION_THEME_STORAGE_KEY) return;
    tabChoice = null;
    onChange();
  };
  media.addEventListener("change", onChange);
  window.addEventListener("storage", onStorage);
  window.addEventListener(changeEvent, onChange);
  return () => {
    media.removeEventListener("change", onChange);
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(changeEvent, onChange);
  };
}

export function CompanionThemeScope({ children, className }: { children: ReactNode; className: string }) {
  const theme = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  return <ThemeContext.Provider value={theme}>
    <div id="companion-theme" className={`companion-theme ${className}`} data-companion-theme={theme} suppressHydrationWarning>
      {children}
    </div>
  </ThemeContext.Provider>;
}

export function CompanionThemeToggle() {
  const theme = useContext(ThemeContext);
  const label = theme === "dark" ? "切换到亮色主题" : "切换到深色主题";
  function toggle() {
    const next = getSnapshot() === "dark" ? "light" : "dark";
    tabChoice = next;
    try { localStorage.setItem(COMPANION_THEME_STORAGE_KEY, next); } catch {}
    window.dispatchEvent(new Event(changeEvent));
  }
  return <button type="button" className="companion-theme-toggle" aria-label={label} title={label} onClick={toggle}>
    <Sun className="companion-theme-sun" size={16} strokeWidth={1.7} aria-hidden="true" />
    <Moon className="companion-theme-moon" size={16} strokeWidth={1.7} aria-hidden="true" />
  </button>;
}
