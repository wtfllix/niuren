import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

const route = vi.hoisted(() => ({ pathname: "/" }));
vi.mock("next/navigation", () => ({
  usePathname: () => route.pathname,
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn(), forward: vi.fn(), refresh: vi.fn() }),
}));
import { SiteShell } from "@/components/site-shell";

const props = Object.fromEntries(["children", "header", "decorations", "music", "footer"].map((name) => [name, createElement("div", { "data-part": name }, name)])) as Parameters<typeof SiteShell>[0];
describe("companion's isolated shell", () => {
  it.each(["/companion", "/danmu/studio", "/danmu/studio/demo"])("hides unrelated chrome on %s", (pathname) => {
    route.pathname = pathname;
    const html = renderToStaticMarkup(createElement(SiteShell, props));
    expect(html).toContain('data-part="children"');
    for (const part of ["header", "decorations", "music", "footer"]) expect(html).not.toContain(`data-part="${part}"`);
    expect(html).toContain(pathname === "/companion" ? "is-companion-workspace" : "is-studio-workspace");
  });
  it.each(["/", "/map", "/danmu", "/account", "/companion-other"])("preserves all existing chrome on %s", (pathname) => {
    route.pathname = pathname;
    const html = renderToStaticMarkup(createElement(SiteShell, props));
    for (const part of Object.keys(props)) expect(html).toContain(`data-part="${part}"`);
    expect(html).not.toContain("is-companion-workspace");
    expect(html).not.toContain("is-studio-workspace");
  });
  it("provides the public page entry and scopes the 280px exception to companion", () => {
    expect(readFileSync("app/companion/page.tsx", "utf8")).toContain('canonical: "/companion"');
    expect(readFileSync("app/companion/companion.css", "utf8")).toContain("body:has(.is-companion-workspace) { min-width: 0;");
  });
});
