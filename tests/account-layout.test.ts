import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const component = readFileSync("components/account-controls.tsx", "utf8");
const css = readFileSync("app/account.css", "utf8");

describe("account workspace", () => {
  it("keeps account modules in an extensible sidebar configuration", () => {
    expect(component).toMatch(/const accountViews = \[[^]*我的互动[^]*账号与安全/);
    expect(component).not.toMatch(/accountViews = \[[^]*待合并记录/);
    expect(component).toContain('aria-label="账号页面"');
    expect(component).toContain('aria-current={view === item.id ? "page" : undefined}');
  });

  it("uses a two-column desktop layout and a compact mobile module switcher", () => {
    expect(css).toMatch(/\.account-workspace\s*\{[^}]*grid-template-columns:/);
    expect(css).toMatch(/@media\s*\(max-width: 760px\)[^]*\.account-nav\s*\{[^}]*grid-template-columns:\s*repeat\(2,/);
  });

  it("keeps skipped imports available from the activity view", () => {
    expect(component).toContain("待保存的游客记录");
    expect(component).toContain("稍后处理");
    expect(component).not.toContain('{ action: "dismiss-imports" }');
  });

  it("reveals and permanently displays the account public number", () => {
    expect(component).toContain("欢迎加入牛棚");
    expect(component).toContain("收下通行证");
    expect(component).toContain("NIU ID");
    expect(component).toContain('{ action: "acknowledge-number" }');
    expect(component).toContain("account-number-inline");
    expect(css).toContain(".account-public-number");
    expect(css).toMatch(/\.account-public-number\s*\{[^}]*font-variant-numeric:\s*tabular-nums/);
  });
});
