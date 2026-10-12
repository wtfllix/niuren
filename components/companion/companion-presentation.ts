import type { CompanionView } from "@/lib/companion/browser-client";
import { COMPANION_MAX_GAP_SECONDS } from "@/lib/companion/config";

export function formatCompanionBroadcast(seconds: number) {
  const minutes = Math.floor(seconds / 60);
  if (minutes < 1) return "本场刚刚开始陪伴";
  if (minutes < 60) return `本场已经一起待了 ${minutes} 分钟`;
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  return `本场已经一起待了 ${hours} 小时${remainder ? ` ${remainder} 分钟` : ""}`;
}

/** Display mapping only; it never changes the presence or crediting state. */
export function companionMood(view: CompanionView, now: number) {
  const stale = view.confirmedAt !== null && now - view.confirmedAt > COMPANION_MAX_GAP_SECONDS * 1000;
  if (view.message || view.needsRecovery || (view.sessionId && (view.pausedAt !== null || stale))) return "reconnecting";
  if (view.loading || !view.sessionId) return "initializing";
  return view.liveStatus;
}

export type CompanionMood = ReturnType<typeof companionMood>;

export const companionStatus = {
  live: "陪伴中", offline: "等待开播", unknown: "今天也一起待着", initializing: "正在连接", reconnecting: "正在重连",
} satisfies Record<CompanionMood, string>;

export const companionCowCopy = {
  live: { title: "今天也一起看吧", detail: "我就在这里陪你慢慢看" },
  offline: { title: "我先在这里等着", detail: "开播以后，我们继续一起待着" },
  unknown: { title: "留个位置，一起长大", detail: "在这里陪你慢慢看直播" },
  initializing: { title: "留个位置，一起长大", detail: "在这里陪你慢慢看直播" },
  reconnecting: { title: "我就在这里等你", detail: "连接恢复后，我们继续一起看" },
} satisfies Record<CompanionMood, { title: string; detail: string }>;
