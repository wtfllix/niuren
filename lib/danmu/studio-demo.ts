import type { StudioState } from "@/lib/danmu/studio-state";
import type { StudioChatEvent, StudioGiftEvent, StudioPaidMessage } from "@/lib/danmu/studio-types";

const chatSamples = [
  ["小麦", "主播，声音和画面都很清楚！"],
  ["山海", "刚进直播间，今天在哪里呀？"],
  ["阿七", "这个角度看过去好漂亮。"],
  ["橙子", "大家晚上好，终于赶上直播了。"],
  ["圆圆", "主播可以再介绍一下刚才说的地方吗？"],
  ["星星", "收到收到，弹幕测试正常。"],
  ["木木", "哈哈哈，刚才那一幕太有意思了。"],
  ["小鹿", "今天的网络很稳定，放心播！"],
  ["听风", "给新来的朋友打个招呼～"],
  ["海盐", "主播辛苦啦，记得喝水。"],
] as const;

const giftSamples = [
  ["阿布", "金魔法杖", 1, 800],
  ["豆包", "浪漫花海", 2, 600],
  ["小鱼", "应援气球", 3, 450],
] as const;

const paidSamples = [
  ["可乐", "主播，等会儿可以给大家看看前面的风景吗？", 500],
  ["晚风", "今天这场直播太开心了，祝大家玩得开心！", 800],
  ["小满", "刚来的朋友记得关注主播，精彩内容不要错过。", 1_200],
] as const;

export function createStudioDemoState(now = Date.now()): StudioState {
  const occurredAt = (secondsAgo: number) => new Date(now - secondsAgo * 1_000).toISOString();
  const chats: StudioChatEvent[] = chatSamples.map(([name, content], index) => ({
    eventType: "chat",
    priority: "normal",
    id: `demo-chat-${index}`,
    sourceMessageId: `demo-chat-source-${index}`,
    sourcePushMessageId: null,
    roomId: "116864",
    sessionId: "demo-session",
    occurredAt: occurredAt(index * 14 + 2),
    sender: { uid: `demo-chat-${index}`, name, avatar: null },
    content,
    fanBadge: index === 2 ? { name: "牛崽", level: 8 } : null,
  }));
  const gifts: StudioGiftEvent[] = giftSamples.map(([name, giftName, count, totalHuyaCoin], index) => ({
    eventType: "gift",
    priority: "important",
    id: `demo-gift-${index}`,
    occurredAt: occurredAt(index * 32 + 20),
    sender: { uid: `demo-gift-${index}`, name, avatar: null },
    gift: { itemType: 14, name: giftName, count, totalHuyaCoin },
  }));
  const paidMessages: StudioPaidMessage[] = paidSamples.map(([name, content, huyaCoin], index) => ({
    sourceMessageId: `demo-paid-${index}`,
    sender: { uid: `demo-paid-${index}`, name, avatar: null },
    target: null,
    content,
    payment: { huyaCoin },
    display: {
      level: 2,
      totalSec: 1_800,
      remainingSec: 1_800,
      expireAt: new Date(now + (20 + index * 2) * 60_000).toISOString(),
    },
    priority: "critical",
  }));

  return {
    connection: "open",
    feed: [...chats, ...gifts].sort((left, right) => Date.parse(right.occurredAt) - Date.parse(left.occurredAt)),
    pending: [],
    paidMessages,
    acknowledgedPaidMessageIds: [],
    priorityGifts: gifts.map((event) => ({ event, expiresAt: now + 30 * 60_000 })),
    seenKeys: [],
    paused: false,
    readingLocked: false,
    lastBusinessEventAt: now,
    bootstrap: {
      generatedAt: new Date(now).toISOString(),
      room: {
        roomId: "116864",
        anchorName: "演示主播",
        liveStatus: "live",
        collectorStatus: "listening",
        title: "主播工作台演示",
        category: "户外",
        lastMessageAt: new Date(now).toISOString(),
      },
      session: {
        status: "active",
        startedAt: new Date(now - 45 * 60_000).toISOString(),
        endedAt: null,
        title: "主播工作台演示",
      },
      messageCount: 1_286,
      chats,
    },
    bootstrapError: null,
  };
}
