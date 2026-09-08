import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const dashboard = readFileSync("components/danmu-dashboard.tsx", "utf8");
const hotBoard = readFileSync("components/danmu-hot-board.tsx", "utf8");
const css = readFileSync("app/globals.css", "utf8");

describe("danmu copy controls", () => {
  it("lets every realtime ranking entry copy its message", () => {
    expect(dashboard).toContain("navigator.clipboard.writeText(content)");
    expect(dashboard).toContain('title={copied ? "已复制" : "复制弹幕"}');
    expect(dashboard).toContain("<Copy size={14} />");
  });

  it("lets every historical hot ranking entry copy independently of reactions", () => {
    expect(hotBoard).toContain("navigator.clipboard.writeText(item.content)");
    expect(hotBoard).toContain("hot-board-copy-button");
    expect(hotBoard).toContain('title={copiedId === item.id ? "已复制" : "复制弹幕"}');
    expect(css).toMatch(/\.hot-board-actions \.hot-board-copy-button\s*\{[^}]*min-width:\s*36px/);
  });
});
