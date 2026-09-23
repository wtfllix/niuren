import { describe, expect, it } from "vitest";
import {
  initialStudioState,
  STUDIO_FEED_CAP,
  studioReducer,
} from "@/lib/danmu/studio-state";
import type { StudioChatEvent, StudioGiftEvent, StudioPaidMessage } from "@/lib/danmu/studio-types";

function chat(id: string): StudioChatEvent {
  return {
    eventType: "chat", priority: "normal", id, sourceMessageId: `source-${id}`,
    sourcePushMessageId: null, roomId: "room", sessionId: null,
    occurredAt: new Date(1_700_000_000_000 + Number(id) * 1_000).toISOString(),
    sender: { uid: id, name: `用户${id}`, avatar: null }, content: `消息${id}`, fanBadge: null,
  };
}

function gift(id: string): StudioGiftEvent {
  return {
    eventType: "gift", priority: "important", id,
    occurredAt: "2026-09-22T12:00:00.000Z",
    sender: { uid: id, name: "礼物用户", avatar: null },
    gift: { itemType: 1, name: "金魔法杖", count: 1, totalHuyaCoin: 300 },
  };
}

function paid(id: string, expireAt: string, totalSec = 30): StudioPaidMessage {
  return {
    sourceMessageId: id, sender: { uid: id, name: "付费用户", avatar: null }, target: null,
    content: "上头条", payment: { huyaCoin: 500 },
    display: { level: 1, totalSec, remainingSec: 30, expireAt }, priority: "critical",
  };
}

describe("studio realtime state", () => {
  it("appends chat, deduplicates ids, and preserves content while reconnecting", () => {
    const withChat = studioReducer(initialStudioState, { type: "event", event: chat("1"), receivedAt: 100 });
    const duplicate = studioReducer(withChat, { type: "event", event: chat("1"), receivedAt: 200 });
    const reconnecting = studioReducer(duplicate, { type: "connection", state: "reconnecting" });
    expect(reconnecting.feed).toHaveLength(1);
    expect(reconnecting.feed[0]).toMatchObject({ id: "1", priority: "normal" });
    expect(reconnecting.connection).toBe("reconnecting");
  });

  it("adds gift to feed and the temporary priority area", () => {
    const state = studioReducer(initialStudioState, { type: "event", event: gift("gift-1"), receivedAt: 1_000 });
    expect(state.feed[0]).toMatchObject({ id: "gift-1", priority: "important" });
    expect(state.priorityGifts[0]).toMatchObject({ event: { id: "gift-1" }, expiresAt: 16_000 });
  });

  it("keeps the latest ten priority gifts and expires them after fifteen seconds", () => {
    let state = initialStudioState;
    for (let index = 0; index < 11; index += 1) {
      state = studioReducer(state, { type: "event", event: gift(`gift-${index}`), receivedAt: 1_000 + index });
    }
    expect(state.priorityGifts).toHaveLength(10);
    expect(state.priorityGifts[0].event.id).toBe("gift-10");
    expect(state.priorityGifts.at(-1)?.event.id).toBe("gift-1");
    const expired = studioReducer(state, { type: "expire", now: 16_005 });
    expect(expired.priorityGifts.map((item) => item.event.id)).toEqual([
      "gift-10", "gift-9", "gift-8", "gift-7", "gift-6",
    ]);
  });

  it("replaces paid snapshot and removes items by expire_at", () => {
    const first = studioReducer(initialStudioState, {
      type: "paid_snapshot",
      items: [paid("old", "2026-09-22T12:00:10.000Z")],
      receivedAt: 1,
    });
    const replacement = studioReducer(first, {
      type: "paid_snapshot",
      items: [paid("new", "2026-09-22T12:00:20.000Z")],
      receivedAt: 2,
    });
    expect(replacement.feed).toEqual([]);
    expect(replacement.paidMessages.map((item) => item.sourceMessageId)).toEqual(["new"]);
    const expired = studioReducer(replacement, { type: "expire", now: Date.parse("2026-09-22T12:00:21.000Z") });
    expect(expired.paidMessages).toEqual([]);
  });

  it("marks reset as resyncing without clearing existing content", () => {
    const withChat = studioReducer(initialStudioState, { type: "event", event: chat("1"), receivedAt: 100 });
    const reset = studioReducer(withChat, { type: "reset", at: 200 });
    expect(reset.connection).toBe("resyncing");
    expect(reset.feed).toHaveLength(2);
    expect(reset.feed[0]).toMatchObject({ eventType: "system", content: "实时流已重新同步" });
    expect(reset.feed[1]).toMatchObject({ id: "1" });
  });

  it("applies the current paid snapshot immediately after reset", () => {
    const previous = studioReducer(initialStudioState, {
      type: "paid_snapshot",
      items: [paid("old", "2026-09-22T12:00:10.000Z")],
      receivedAt: 1,
    });
    const reset = studioReducer(previous, { type: "reset", at: 2 });
    const current = studioReducer(reset, {
      type: "paid_snapshot",
      items: [paid("current", "2026-09-22T12:01:00.000Z")],
      receivedAt: 3,
    });
    expect(current.connection).toBe("resyncing");
    expect(current.paidMessages.map((item) => item.sourceMessageId)).toEqual(["current"]);
  });

  it("sorts paid messages by publish time and keeps acknowledged items hidden", () => {
    const first = paid("first", "2026-09-22T12:02:00.000Z", 120);
    const second = paid("second", "2026-09-22T12:02:00.000Z", 60);
    const snapshot = studioReducer(initialStudioState, {
      type: "paid_snapshot", items: [second, first], receivedAt: 1,
    });
    expect(snapshot.paidMessages.map((item) => item.sourceMessageId)).toEqual(["first", "second"]);

    const acknowledged = studioReducer(snapshot, { type: "acknowledge_paid", sourceMessageId: "first" });
    expect(acknowledged.paidMessages.map((item) => item.sourceMessageId)).toEqual(["second"]);

    const repeated = studioReducer(acknowledged, {
      type: "paid_snapshot", items: [second, first], receivedAt: 2,
    });
    expect(repeated.paidMessages.map((item) => item.sourceMessageId)).toEqual(["second"]);

    const cleared = studioReducer(repeated, { type: "paid_snapshot", items: [], receivedAt: 3 });
    const returned = studioReducer(cleared, { type: "paid_snapshot", items: [first], receivedAt: 4 });
    expect(returned.paidMessages.map((item) => item.sourceMessageId)).toEqual(["first"]);
  });

  it("buffers while reading history and merges pending on demand", () => {
    const locked = studioReducer(initialStudioState, { type: "reading_lock", value: true });
    const pending = studioReducer(locked, { type: "event", event: chat("1"), receivedAt: 100 });
    expect(pending.feed).toEqual([]);
    expect(pending.pending).toHaveLength(1);
    const merged = studioReducer(pending, { type: "merge_pending" });
    expect(merged.pending).toEqual([]);
    expect(merged.feed[0]).toMatchObject({ id: "1" });
  });

  it("pause buffers events without changing the connection", () => {
    const open = studioReducer(initialStudioState, { type: "connection", state: "open" });
    const paused = studioReducer(open, { type: "pause", value: true });
    const pending = studioReducer(paused, { type: "event", event: chat("1"), receivedAt: 100 });
    expect(pending.connection).toBe("open");
    expect(pending.paused).toBe(true);
    expect(pending.pending).toHaveLength(1);
  });

  it("caps the feed and evicts oldest ordinary chat first", () => {
    let state = studioReducer(initialStudioState, { type: "event", event: gift("gift-keep"), receivedAt: 1 });
    for (let index = 0; index < STUDIO_FEED_CAP + 15; index += 1) {
      state = studioReducer(state, { type: "event", event: chat(String(index)), receivedAt: index + 2 });
    }
    expect(state.feed).toHaveLength(STUDIO_FEED_CAP);
    expect(state.feed.some((item) => item.eventType === "gift" && item.id === "gift-keep")).toBe(true);
    expect(state.feed.some((item) => item.eventType === "chat" && item.id === "0")).toBe(false);
  });
});
