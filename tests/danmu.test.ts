import { describe, expect, it } from "vitest";
import {
  safeDecimalNumber,
  upstreamCountsSchema,
  upstreamMessagesSchema,
  upstreamRealtimeTopMessagesSchema,
  upstreamRoomsSchema,
  upstreamSessionsSchema,
  upstreamSessionTopMessagesSchema,
  upstreamTopMessagesSchema,
} from "@/lib/danmu/schemas";
import { createDanmuRange, createSessionRange, parseDanmuScope, shanghaiDate } from "@/lib/danmu/range";
import { createMeaningfulRanking, isLowSignalDanmu } from "@/lib/danmu/content";

describe("弹幕数据适配", () => {
  it("校验房间并丢弃管理接口内部字段", () => {
    const [room] = upstreamRoomsSchema.parse([{
      id: "e944b4a0-d51e-4673-82d0-b12b47dd9c78",
      external_room_id: "13579",
      anchor_uid: "internal-user",
      anchor_name: "测试主播",
      runtime_status: "listening",
      last_checked_at: "2026-09-01T02:24:11.957Z",
      last_message_at: null,
      last_error: "internal-error",
      metadata: { title: "测试直播", category: "主机游戏", liveStatus: 2 },
    }]);
    expect(room.external_room_id).toBe("13579");
    expect(room).not.toHaveProperty("anchor_uid");
    expect(room).not.toHaveProperty("last_error");
  });

  it("接受上游十进制字符串并拒绝不安全整数", () => {
    const [bucket] = upstreamCountsSchema.parse([{ bucket_at: "2026-09-01T02:00:00.000Z", message_count: "171" }]);
    const [ranked] = upstreamTopMessagesSchema.parse([{ rank: "1", content: "测试弹幕", message_count: "3", share: 0.1 }]);
    expect(safeDecimalNumber(bucket.message_count, "message_count")).toBe(171);
    expect(safeDecimalNumber(ranked.rank, "rank")).toBe(1);
    expect(() => safeDecimalNumber("9007199254740992", "message_count")).toThrow("安全整数");
    expect(() => upstreamCountsSchema.parse([{ bucket_at: "2026-09-01T02:00:00.000Z", message_count: 171 }])).toThrow();
  });

  it("允许进行中场次的结束时间为空", () => {
    const [session] = upstreamSessionsSchema.parse([{
      id: "f00e00d0-0fca-431d-a8b9-0e1dc594aafa",
      detected_started_at: "2026-09-01T01:58:13.765Z",
      detected_ended_at: null,
      platform_started_at: null,
      platform_ended_at: null,
      status: "active",
      metadata: { title: "测试直播" },
    }]);
    expect(session.detected_ended_at).toBeNull();
  });

  it("校验四个实时排行窗口的聚合响应", () => {
    const result = upstreamRealtimeTopMessagesSchema.parse({
      room_id: "e944b4a0-d51e-4673-82d0-b12b47dd9c78",
      as_of: "2026-09-01T09:40:03.384Z",
      generated_at: "2026-09-01T09:40:03.396Z",
      windows: [
        {
          window: "15s",
          from: "2026-09-01T09:39:48.384Z",
          to: "2026-09-01T09:40:03.384Z",
          total_messages: "12",
          data_complete: null,
          items: [{ rank: "1", content: "实时 666", message_count: "4", share: 1 / 3 }],
        },
        {
          window: "1m",
          from: "2026-09-01T09:39:03.384Z",
          to: "2026-09-01T09:40:03.384Z",
          total_messages: "12",
          data_complete: null,
          items: [{ rank: "1", content: "1 分钟 666", message_count: "4", share: 1 / 3 }],
        },
        {
          window: "5m",
          from: "2026-09-01T09:35:03.384Z",
          to: "2026-09-01T09:40:03.384Z",
          total_messages: "12",
          data_complete: null,
          items: [{ rank: "1", content: "5 分钟 666", message_count: "4", share: 1 / 3 }],
        },
        {
          window: "10m",
          from: "2026-09-01T09:30:03.384Z",
          to: "2026-09-01T09:40:03.384Z",
          total_messages: "12",
          data_complete: null,
          items: [{ rank: "1", content: "10 分钟 666", message_count: "4", share: 1 / 3 }],
        },
      ],
    });
    expect(result.windows.map((window) => window.window)).toEqual(["15s", "1m", "5m", "10m"]);
    expect(result.windows[0]?.items[0]?.content).toBe("实时 666");
  });

  it("校验场次 Top 聚合响应并保留场次起止时间", () => {
    const result = upstreamSessionTopMessagesSchema.parse({
      room_id: "e944b4a0-d51e-4673-82d0-b12b47dd9c78",
      session_id: "f00e00d0-0fca-431d-a8b9-0e1dc594aafa",
      generated_at: "2026-09-03T19:40:03.396Z",
      session: {
        status: "completed",
        detected_started_at: "2026-09-02T12:00:00.000Z",
        detected_ended_at: "2026-09-02T19:00:00.000Z",
        platform_started_at: null,
        platform_ended_at: null,
        title: "深夜场",
        category: "星秀",
      },
      total_messages: "1500",
      data_complete: false,
      items: [{ rank: "1", content: "666", message_count: "80", share: 0.053 }],
    });
    expect(result.session.detected_ended_at).toBe("2026-09-02T19:00:00.000Z");
    expect(result.data_complete).toBe(false);
    expect(result.items[0]?.content).toBe("666");
    expect(() => upstreamSessionTopMessagesSchema.parse({
      room_id: "e944b4a0-d51e-4673-82d0-b12b47dd9c78",
      session_id: "f00e00d0-0fca-431d-a8b9-0e1dc594aafa",
      generated_at: "2026-09-03T19:40:03.396Z",
      session: { status: "active" },
      total_messages: "1500",
      data_complete: null,
      items: [],
    })).toThrow();
  });

  it("过滤纯符号和纯笑声并重新生成连续排名", () => {
    expect(isLowSignalDanmu("？？？？？？")).toBe(true);
    expect(isLowSignalDanmu("哈哈哈哈哈😄")).toBe(true);
    expect(isLowSignalDanmu("hhh")).toBe(true);
    expect(isLowSignalDanmu("坤哥有没有去过茶会？")).toBe(false);
    expect(isLowSignalDanmu("笑死，这段太好玩了")).toBe(false);
    expect(isLowSignalDanmu("666")).toBe(false);

    expect(createMeaningfulRanking([
      { rank: 1, content: "？？？", messageCount: 9, share: 0.3 },
      { rank: 2, content: "有效内容", messageCount: 5, share: 0.2 },
      { rank: 3, content: "哈哈哈", messageCount: 4, share: 0.1 },
      { rank: 4, content: "另一条内容", messageCount: 3, share: 0.1 },
    ], 10).map((item) => [item.rank, item.content])).toEqual([
      [1, "有效内容"],
      [2, "另一条内容"],
    ]);
  });

  it("最近弹幕公开校验只保留时间和纯文本所需字段", () => {
    const [message] = upstreamMessagesSchema.parse([{
      ingest_id: "internal-message-id",
      sender_uid: "internal-user-id",
      sender_name: "测试昵称",
      occurred_at: "2026-09-01T02:24:46.055Z",
      content: "测试弹幕",
    }]);
    expect(message).toEqual({ occurred_at: "2026-09-01T02:24:46.055Z", content: "测试弹幕" });
  });

  it("按上海自然日生成范围且不延伸到未来", () => {
    const now = new Date("2026-09-01T02:30:00.000Z");
    expect(shanghaiDate(now)).toBe("2026-09-01");
    expect(createDanmuRange("day", now)).toMatchObject({
      from: new Date("2026-08-31T16:00:00.000Z"),
      to: now,
      interval: "5m",
    });
    expect(createDanmuRange("7d", now)).toMatchObject({
      from: new Date("2026-08-25T16:00:00.000Z"),
      interval: "1m",
    });
    expect(createDanmuRange("3d", now)).toMatchObject({
      from: new Date("2026-08-29T16:00:00.000Z"),
      to: now,
      interval: "1m",
    });
    expect(createDanmuRange("30d", now).interval).toBe("1h");
  });

  it("解析页面范围并校验场次时间", () => {
    expect(parseDanmuScope("session")).toBe("session");
    expect(parseDanmuScope("3d")).toBe("3d");
    expect(parseDanmuScope("invalid")).toBe("day");
    expect(createSessionRange("2026-09-01T01:02:13.765Z", null, new Date("2026-09-01T02:00:00Z"))).toMatchObject({
      from: new Date("2026-09-01T01:00:00.000Z"),
      interval: "5m",
    });
    expect(() => createSessionRange("2026-09-01T03:00:00Z", null, new Date("2026-09-01T02:00:00Z"))).toThrow();
  });
});
