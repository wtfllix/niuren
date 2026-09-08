import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync("app/globals.css", "utf8");
const component = readFileSync("components/site-navigation.tsx", "utf8");

describe("desktop navigation", () => {
  it("opens More on hover only for desktop devices with a fine pointer", () => {
    expect(component).toContain('(min-width: 761px) and (hover: hover) and (pointer: fine)');
    expect(component).toMatch(/className=\{`nav-more[^]*?onMouseEnter=\{openMenuOnHover\}[^]*?onMouseLeave=\{closeMenuOnHover\}/);
  });
});

describe("mobile navigation", () => {
  it("keeps the mobile fixed menu relative to the viewport", () => {
    expect(css).toMatch(/@media\s*\(max-width: 760px\)\s*\{\s*\/\*[^]*?\*\/\s*\.site-header\s*\{\s*backdrop-filter:\s*none;/);
  });

  it("only hides desktop-only entries in the top bar, not in the More menu", () => {
    const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
      .filter(([, selectors]) => selectors.includes(".nav-desktop-only"));

    expect(rules.length).toBeGreaterThan(0);
    for (const [, selectors, declarations] of rules) {
      expect(selectors.split(",").map((selector) => selector.trim()))
        .toContain(".main-nav > .nav-desktop-only");
      expect(selectors.split(",").map((selector) => selector.trim()))
        .not.toContain(".nav-desktop-only");
      expect(declarations).toMatch(/display:\s*none/);
    }
  });
});
