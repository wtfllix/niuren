import { describe, expect, it } from "vitest";
import {
  createRankingState,
  formatRankingText,
  moveRankingItem,
  normalizeRankingState,
} from "@/lib/ranking";
import { parseRankingCatalog } from "@/lib/ranking-items";

describe("夯拉排名", () => {
  it("所有人物初始进入待排名区", () => {
    expect(createRankingState(["a", "b"]).unranked).toEqual(["a", "b"]);
  });

  it("移动人物时不会在多个档位重复", () => {
    const initial = createRankingState(["a", "b"]);
    const ranked = moveRankingItem(initial, "a", "hang");
    const movedAgain = moveRankingItem(ranked, "a", "top");
    expect(movedAgain.hang).toEqual([]);
    expect(movedAgain.top).toEqual(["a"]);
    expect(movedAgain.unranked).toEqual(["b"]);
  });

  it("恢复旧缓存时丢弃失效人物并补入新增人物", () => {
    const restored = normalizeRankingState({ hang: ["old", "a", "a"], npc: ["b"] }, ["a", "b", "new"]);
    expect(restored.hang).toEqual(["a"]);
    expect(restored.npc).toEqual(["b"]);
    expect(restored.unranked).toEqual(["new"]);
  });

  it("生成五档文字版结果", () => {
    const ranked = moveRankingItem(createRankingState(["a"]), "a", "hang");
    const text = formatRankingText(ranked, new Map([["a", "嘉宾 A"]]));
    expect(text).toContain("夯：嘉宾 A");
    expect(text).toContain("拉完了：（空）");
  });

  it("独立校验多榜单、候选项和专用图片路径", () => {
    const catalog = { boards: [{ id: "board-1", title: "榜单一", description: "", items: [{ id: "item-1", name: "候选 A", image: "/images/ranking/board-1/a.webp" }] }] };
    expect(parseRankingCatalog(catalog)).toEqual(catalog);
    expect(() => parseRankingCatalog({ boards: [{ ...catalog.boards[0], items: [{ id: "same", name: "A" }, { id: "same", name: "B" }] }] })).toThrow();
    expect(() => parseRankingCatalog({ boards: [catalog.boards[0], { ...catalog.boards[0], title: "重复榜单" }] })).toThrow();
    expect(() => parseRankingCatalog({ boards: [{ ...catalog.boards[0], items: [{ id: "bad", name: "A", image: "/images/people/a.webp" }] }] })).toThrow();
    expect(() => parseRankingCatalog({ boards: [{ ...catalog.boards[0], items: [{ id: "bad", name: "A", image: "/images/ranking/../../../.env.png" }] }] })).toThrow();
  });
});
