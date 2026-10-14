"use client";

import { INITIAL_COMPANION_VIEW, type CompanionView } from "@/lib/companion/browser-client";
import type { DanmuRealtimeTopMessagesResponse } from "@/lib/danmu/types";
import { CompanionWorkspace } from "./companion-experience";
import { CompanionToastProvider } from "./companion-toast";

const view: CompanionView = {
  ...INITIAL_COMPANION_VIEW,
  loading: false,
  user: { id: "cow-local-preview", publicNumber: 2600100, name: "牛崽陪伴预览（模拟）", avatarUrl: null, honor: null },
  stats: { todayCompanionSeconds: 5194, totalCompanionSeconds: 499_320, todayEarnedPoints: 86, lifetimeEarnedPoints: 8280, availablePoints: 8280 },
  broadcast: { id: "cow-demo-broadcast", companionSeconds: 5194 },
  sessionId: "cow-demo-session",
  confirmedAt: 0,
};
const samples = [
  "导师开灯尼龙马！这是预览弹幕，点击内容或复制按钮可以查看牛崽的 Active 状态。",
  "牛棚集合", "这波操作我看懂了", "你说得对", "牛牛别急",
  "再来一把", "好活当赏", "先喝口水", "今天又一起见面啦", "在这里陪你慢慢看直播",
];
const timestamp = "2026-10-13T00:00:00.000Z";
const data: DanmuRealtimeTopMessagesResponse = {
  asOf: timestamp,
  generatedAt: timestamp,
  windows: (["1m", "5m", "10m"] as const).map((window, windowIndex) => ({
    window, from: timestamp, to: timestamp, totalMessages: 60_000, dataComplete: true,
    items: samples.map((content, index) => ({ rank: index + 1, content, messageCount: (1828 - index * 133) * (windowIndex + 1), share: .1 })),
  })),
};
const top = { data, loading: false, interrupted: false };

/** Local visual preview only: no identity lookup, polling, sessions or points. */
export function CompanionDemo({ checkinPreview = false }: { checkinPreview?: boolean }) {
  return <CompanionToastProvider preview={checkinPreview ? { type: "success", message: "今日打卡完成", reward: 1 } : undefined}><div className="companion-experience">
    <CompanionWorkspace view={view} now={0} retry={() => undefined} top={top} />
  </div></CompanionToastProvider>;
}
