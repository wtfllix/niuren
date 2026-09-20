import { describe, expect, it } from "vitest";
import {
  createDanmuRadarDays,
  detectActiveSegments,
  downsampleForDisplay,
  fillMinuteSeries,
  getMinuteAtPointerPosition,
  getNiceYAxisMax,
  getYAxisTicks,
  scaleDanmuCountToY,
} from "@/lib/danmu/radar";
import type { DanmuCountsResponse } from "@/lib/danmu/types";

function minutes(counts: number[]) {
  return counts.map((messageCount, minuteOfDay) => ({ minuteOfDay, messageCount }));
}

describe("弹幕活跃时段", () => {
  it("凌晨到 03:00 有弹幕时，只显示约 00:00 到 03:05", () => {
    const counts = Array(1440).fill(0) as number[];
    counts.fill(10, 0, 181);
    expect(detectActiveSegments(minutes(counts))).toMatchObject([{ startMinute: 0, endMinute: 185, totalCount: 1810 }]);
  });

  it("凌晨和傍晚的弹幕形成两条独立时间轴", () => {
    const counts = Array(1440).fill(0) as number[];
    counts.fill(10, 0, 121);
    counts.fill(10, 1080);
    expect(detectActiveSegments(minutes(counts)).map(({ startMinute, endMinute }) => [startMinute, endMinute])).toEqual([
      [0, 125],
      [1075, 1439],
    ]);
  });

  it("10 分钟和 20 分钟空档不断段，超过 20 分钟断段", () => {
    const counts = Array(40).fill(0) as number[];
    counts[0] = 10;
    counts[11] = 10;
    expect(detectActiveSegments(minutes(counts))).toHaveLength(1);
    counts[11] = 0;
    counts[21] = 10;
    expect(detectActiveSegments(minutes(counts))).toHaveLength(1);
    counts[21] = 0;
    counts[22] = 10;
    expect(detectActiveSegments(minutes(counts))).toHaveLength(2);
  });

  it("两小时空档断段，起止 padding 不跨日界", () => {
    const counts = Array(1440).fill(0) as number[];
    counts[0] = 10;
    counts[121] = 20;
    counts[1439] = 30;
    expect(detectActiveSegments(minutes(counts)).map(({ startMinute, endMinute }) => [startMinute, endMinute])).toEqual([
      [0, 5],
      [116, 126],
      [1434, 1439],
    ]);
  });

  it("全天没有已采集弹幕时不生成图表区间", () => {
    expect(detectActiveSegments(minutes(Array(1440).fill(0)))).toEqual([]);
  });

  it("今天只填到当前上海时间，segment 不延伸到未来", () => {
    const data: DanmuCountsResponse = {
      scope: "3d",
      from: "2026-09-17T16:00:00.000Z",
      to: "2026-09-20T07:32:20.000Z",
      interval: "1m",
      generatedAt: "2026-09-20T07:32:20.000Z",
      dataComplete: null,
      items: [
        { bucketAt: "2026-09-18T12:30:00.000Z", messageCount: 100 },
        { bucketAt: "2026-09-19T12:30:00.000Z", messageCount: 120 },
        { bucketAt: "2026-09-20T07:32:00.000Z", messageCount: 10 },
      ],
      summary: { messageCount: 230, uniqueSenders: null, activeSessionCount: null, peak: null },
    };
    const days = createDanmuRadarDays(data);
    expect(days.map((day) => [day.dateKey, day.minutes.length])).toEqual([
      ["2026-09-20", 933],
      ["2026-09-19", 1440],
      ["2026-09-18", 1440],
    ]);
    expect(days[0].minutes.at(-1)).toEqual({ minuteOfDay: 932, messageCount: 10 });
    expect(days[0].segments).toMatchObject([{ startMinute: 927, endMinute: 932 }]);
  });
});

describe("折线显示与逐分钟读数", () => {
  it("1440 个密集分钟降采样后仍保留短暂峰值", () => {
    const counts = Array(1440).fill(12) as number[];
    counts[777] = 146;
    const raw = minutes(counts);
    const display = downsampleForDisplay(raw, 400);
    expect(display.length).toBeLessThanOrEqual(402);
    expect(display).toContainEqual({ minuteOfDay: 777, messageCount: 146 });
    expect(raw[777].messageCount).toBe(146);
    expect(display[0].minuteOfDay).toBe(0);
    expect(display.at(-1)?.minuteOfDay).toBe(1439);
  });

  it("手机 300px 宽度下 pointer 仍读取原始一分钟，而非显示 bucket", () => {
    const raw = fillMinuteSeries([{ minuteOfDay: 571, messageCount: 186 }, { minuteOfDay: 572, messageCount: 250 }], 660).slice(540, 660);
    const display = downsampleForDisplay(raw, 40);
    expect(display.some((minute) => minute.minuteOfDay === 571)).toBe(false);
    expect(getMinuteAtPointerPosition(raw, 100 + 31.1 / 120 * 300, 100, 300)).toEqual({ minuteOfDay: 571, messageCount: 186 });
    expect(getMinuteAtPointerPosition(raw, 100, 100, 300)?.minuteOfDay).toBe(540);
    expect(getMinuteAtPointerPosition(raw, 400, 100, 300)?.minuteOfDay).toBe(659);
  });

  it.each([
    [12, 20],
    [62, 75],
    [100, 125],
    [217, 250],
    [319, 350],
    [1000, 1100],
  ])("峰值 %i 使用紧凑 Y 上限 %i", (peak, expected) => {
    expect(getNiceYAxisMax(peak)).toBe(expected);
  });

  it("Y 轴刻度从 0 开始，含中间和顶部刻度", () => {
    expect(getYAxisTicks(125)).toEqual([0, 50, 100, 125]);
    expect(getYAxisTicks(250)).toEqual([0, 100, 200, 250]);
    expect(getYAxisTicks(350)).toEqual([0, 100, 200, 300, 350]);
  });

  it("线性 Y 轴保持 100 条相对于 20 条的五倍高度", () => {
    const bottom = 188;
    const y0 = scaleDanmuCountToY(0, 125, 28, bottom);
    const y20 = scaleDanmuCountToY(20, 125, 28, bottom);
    const y100 = scaleDanmuCountToY(100, 125, 28, bottom);
    expect(y0).toBe(bottom);
    expect((bottom - y100) / (bottom - y20)).toBeCloseTo(5);
    expect(y100).toBeLessThan(y20);
  });
});
