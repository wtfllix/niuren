import { readFileSync, existsSync } from "node:fs";
import { describe, expect, it } from "vitest";

const layout = readFileSync("app/layout.tsx", "utf8");
const shell = readFileSync("components/site-shell.tsx", "utf8");
const home = readFileSync("app/page.tsx", "utf8");
const component = readFileSync("components/site-doodles.tsx", "utf8");
const css = readFileSync("app/globals.css", "utf8");

describe("shared site decoration", () => {
  it("mounts once in the root main, not in the homepage", () => {
    expect(layout.match(/<SiteDoodles\s*\/>/g)).toHaveLength(1);
    expect(layout).toContain("decorations={<SiteDoodles />}");
    expect(shell).toMatch(/<main[^>]*className=\{`site-main/);
    expect(shell).toContain("{studioMode ? null : decorations}");
    expect(home).not.toMatch(/HomeDoodles|SiteDoodles/);
  });

  it("is static and hidden from assistive technology", () => {
    expect(component).toContain('className="site-doodles" aria-hidden="true"');
    expect(component).not.toContain('"use client"');
    expect(css).toMatch(/\.site-doodles\s*\{[^}]*z-index: -1;[^}]*overflow: hidden;[^}]*pointer-events: none;/);
    expect(css).toMatch(/\.site-main\s*\{[^}]*display: flow-root;/);
    expect(css).not.toMatch(/\.site-main\s*\{[^}]*(isolation|z-index|overflow):/);
  });

  it("uses six existing local SVG assets", () => {
    const assets = [...new Set([...css.matchAll(/url\("(\/images\/decor\/koboyo\/[^"\s]+\.svg)"\)/g)].map((match) => match[1]))];
    expect(assets).toHaveLength(6);
    for (const asset of assets) {
      expect(existsSync(`public${asset}`), asset).toBe(true);
    }
    expect(component.match(/className="site-koboyo site-koboyo-/g)).toHaveLength(6);
    expect(css).not.toMatch(/home-doodle|home-koboyo/);
  });
});
