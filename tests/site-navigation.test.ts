import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync("app/brand-v1.css", "utf8");
const navigation = readFileSync("components/site-navigation.tsx", "utf8");
const drawer = readFileSync("components/site-drawer.tsx", "utf8");

describe("site drawer navigation", () => {
  it("keeps the compact top navigation and preserves the account entry", () => {
    expect(navigation).toContain("<AccountEntry variant=\"avatar\" />");
    expect(navigation).toContain("aria-controls=\"site-drawer\"");
    expect(navigation).toContain("useCommunityEnabled");
    expect(navigation).not.toContain("onMouseEnter");
  });

  it("uses a body portal and a left overlay drawer", () => {
    expect(drawer).toContain("createPortal");
    expect(drawer).toContain("document.body");
    expect(drawer).toContain('data-niu-brand="v1"');
    expect(css).toMatch(/\.site-drawer-layer\s*\{[^}]*position:\s*fixed/);
    expect(css).toMatch(/\.site-drawer\s*\{[^}]*transform:\s*translateX\(-100%\)/);
    expect(css).toContain("z-index: 1200");
  });

  it("keeps every confirmed menu item and external-link attributes", () => {
    for (const href of ["/say", "/map", "/ranking", "/games/swing", "/games/merge-calf", "/games/shanghai-2026-group", "/games/shanghai-2026-playoffs", "/danmu", "/danmu/hot", "/pubg", "/companion", "/stats", "/calf-note", "https://www.huya.com/116864", "https://kook.vip/2LFfNQ"]) expect(navigation).toContain(href);
    expect(drawer).toContain('target="_blank"');
    expect(drawer).toContain('rel="noopener noreferrer"');
    expect(navigation).not.toContain("/cinema");
    expect(navigation).not.toContain("/replay");
  });

  it("implements single-open accordion state and pathname matching", () => {
    expect(drawer).toContain("setExpanded(isExpanded ? null : menu.name)");
    expect(drawer).toContain("aria-expanded={isExpanded}");
    expect(drawer).toContain("menuForPath(pathname)");
    expect(navigation).toContain("pathname === href || pathname.startsWith(`${href}/`)");
    expect(navigation).toContain("if (href === \"/\" || exact) return pathname === href");
  });

  it("supports focus trapping, Escape, scroll locking, and reduced motion", () => {
    expect(drawer).toContain('event.key === "Escape"');
    expect(drawer).toContain('event.key !== "Tab"');
    expect(drawer).toContain('document.body.style.overflow = "hidden"');
    expect(drawer).toContain('aria-modal="true"');
    expect(css).toContain("@media (prefers-reduced-motion: reduce)");
  });
});
