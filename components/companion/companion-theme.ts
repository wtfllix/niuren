export type CompanionTheme = "light" | "dark";
export const COMPANION_THEME_STORAGE_KEY = "niu123.companion.theme";

export function resolveCompanionTheme(saved: unknown, systemDark: boolean): CompanionTheme {
  return saved === "light" || saved === "dark" ? saved : systemDark ? "dark" : "light";
}

// Runs while the HTML is parsed, before the companion content is painted.
// Only the scoped attribute is changed; React suppresses that one hydration diff.
export const companionThemeBootstrap = `(() => {
  const scope = document.getElementById("companion-theme");
  if (!scope) return;
  let saved;
  try { saved = localStorage.getItem("${COMPANION_THEME_STORAGE_KEY}"); } catch {}
  scope.dataset.companionTheme = saved === "light" || saved === "dark"
    ? saved : matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
})();`;
