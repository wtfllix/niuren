import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync("app/globals.css", "utf8");
const navigation = readFileSync("components/site-navigation.tsx", "utf8");

describe("desktop navigation", () => {
  it("opens every secondary menu on hover only for desktop devices with a fine pointer", () => {
    expect(navigation).toContain('(min-width: 761px) and (hover: hover) and (pointer: fine)');
    expect(navigation).toContain("onMouseEnter={() => openMenuOnHover(menu.name)}");
    expect(navigation).toContain("onMouseLeave={closeMenuOnHover}");
  });

  it("hides the redundant close button only when hover navigation is available", () => {
    expect(css).toMatch(/@media\s*\(min-width: 761px\) and \(hover: hover\) and \(pointer: fine\)\s*\{\s*\.nav-menu-panel > header button\s*\{\s*display:\s*none;/);
  });
});

describe("mobile navigation", () => {
  it("keeps the mobile fixed menu relative to the viewport", () => {
    expect(css).toMatch(/@media\s*\(max-width: 760px\)\s*\{\s*\/\*[^]*?\*\/\s*\.site-header\s*\{\s*backdrop-filter:\s*none;/);
  });

  it("groups interaction, danmu and secondary destinations", () => {
    expect(navigation).toMatch(/interactionItems[^]*navigation\.say[^]*navigation\.ranking/);
    expect(navigation).toMatch(/interactionItems[^]*label: "地图", href: "\/map", kind: "interactive"/);
    expect(navigation).toMatch(/interactionItems[^]*label: "牛知了", href: "\/games\/swing", kind: "interactive"/);
    expect(navigation).toMatch(/interactionItems[^]*label: "合成大牛崽", href: "\/games\/merge-calf", kind: "interactive"/);
    expect(navigation).toMatch(/danmuItems[^]*navigation\.danmu[^]*navigation\.danmuHot/);
    expect(navigation).toMatch(/moreItems[^]*navigation\.stats[^]*navigation\.calfNote[^]*navigation\.liveRoom[^]*navigation\.community/);
  });

  it("links the calf note from the more menu instead of the home hero", () => {
    expect(navigation).toMatch(/label: copy\.navigation\.calfNote, href: "\/calf-note"/);
    expect(readFileSync("app/page.tsx", "utf8")).not.toContain('href="/calf-note"');
  });

  it("keeps the account avatar as the sixth mobile navigation item", () => {
    expect(navigation).toContain('<AccountEntry variant="avatar" />');
    expect(css).toMatch(/grid-template-columns:\s*repeat\(6, minmax\(0, 1fr\)\)/);
  });
});
