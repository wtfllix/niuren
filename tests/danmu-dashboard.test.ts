import { describe, expect, it } from "vitest";
import { danmuTopLabels } from "@/components/danmu-dashboard";

describe("弹幕 Top 50 范围文案", () => {
  it("场次排行使用本场文案", () => {
    expect(danmuTopLabels("session")).toMatchObject({
      eyebrow: "SESSION TOP 50",
      title: "本场弹幕 Top 50",
      incomplete: "本场采集存在缺口",
      empty: "这场直播还没有可排行的弹幕。",
    });
  });

  it("每日降级排行完整切换为今日文案", () => {
    expect(danmuTopLabels("day")).toMatchObject({
      eyebrow: "TODAY'S TOP 50",
      title: "今日弹幕 Top 50",
      incomplete: "今日采集存在缺口",
      empty: "今天还没有可排行的弹幕。",
    });
    expect(danmuTopLabels("day").description).toContain("已降级为今日统计");
  });
});
