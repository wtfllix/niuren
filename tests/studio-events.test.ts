import { describe, expect, it } from "vitest";
import {
  parseStudioChatEvent,
  parseStudioGiftEvent,
  parseStudioPaidSnapshot,
} from "@/lib/danmu/studio-events";

describe("studio SSE event parsing", () => {
  it("keeps chat ids as strings and accepts a null source_push_message_id", () => {
    const event = parseStudioChatEvent({
      event_type: "chat",
      id: "90071992547409931234",
      source_message_id: "source-1",
      source_push_message_id: null,
      room_id: "room-1",
      session_id: null,
      occurred_at: "2026-09-22T12:00:00.000Z",
      sender: { uid: "80000000000000000001", name: "张三", avatar: null, noble_level: 4 },
      content: "今天下雨了",
      fan_badge: { anchor_uid: "anchor-1", name: "牛棚", level: 8, custom: true },
    });
    expect(event).toMatchObject({
      id: "90071992547409931234",
      sourcePushMessageId: null,
      priority: "normal",
      sender: { uid: "80000000000000000001", name: "张三", nobleLevel: 4 },
      fanBadge: { name: "牛棚", level: 8 },
    });
  });

  it("uses the SSE id when gift data omits id and marks it important", () => {
    const event = parseStudioGiftEvent({
      event_type: "gift",
      occurred_at: "2026-09-22T12:00:01.000Z",
      sender: { uid: null, name: "李四" },
      gift: { item_type: 14, name: "金魔法杖", count: 2, total_huya_coin: 300 },
    }, "sse-42");
    expect(event).toMatchObject({ id: "sse-42", priority: "important", gift: { totalHuyaCoin: 300 } });
  });

  it("parses paid snapshot as replaceable critical state", () => {
    const items = parseStudioPaidSnapshot({
      event_type: "paid_message_snapshot",
      items: [{
        source_message_id: "paid-1",
        sender: { uid: "1", name: "王五" },
        target: { uid: "2", name: "主播" },
        content: "请看这条",
        payment: { huya_coin: 500 },
        display: { level: 2, total_sec: 30, remaining_sec: 28, expire_at: "2026-09-22T12:00:30.000Z" },
      }],
    });
    expect(items).toHaveLength(1);
    expect(items?.[0]).toMatchObject({
      sourceMessageId: "paid-1",
      priority: "critical",
      payment: { huyaCoin: 500 },
      display: { remainingSec: 28, expireAt: "2026-09-22T12:00:30.000Z" },
    });
    expect(parseStudioPaidSnapshot({ items: [] })).toEqual([]);
  });

  it("preserves an empty paid-message content string", () => {
    const items = parseStudioPaidSnapshot({
      event_type: "paid_message_snapshot",
      items: [{
        source_message_id: "paid-empty",
        sender: { uid: "1", name: "王五" },
        content: "",
        payment: { huya_coin: 10 },
        display: { level: 1, total_sec: 30, remaining_sec: 28, expire_at: "2026-09-22T12:00:30.000Z" },
      }],
    });
    expect(items?.[0]?.content).toBe("");
  });
});
