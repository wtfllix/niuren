import { describe, expect, it } from "vitest";
import { filterPeople } from "@/lib/search";
import type { PersonSummary } from "@/lib/types";

const fixtures: PersonSummary[] = [
  {
    id: "person_1",
    slug: "xiaoyu",
    name: "小雨",
    aliases: ["雨姐"],
    summary: "测试人物",
    firstSeen: "2024-08-01",
    tags: ["户外", "2024"],
    timelinePhoto: "/images/x.svg",
    isDemo: false,
  },
];

describe("人物搜索", () => {
  it.each(["小雨", "雨姐", "户外", "2024"])("能通过 %s 匹配", (query) => {
    expect(filterPeople(fixtures, query)).toHaveLength(1);
  });

  it("限制并安全处理超长查询", () => {
    expect(filterPeople(fixtures, "x".repeat(200))).toEqual([]);
  });
});
