"use client";

import { useEffect } from "react";
import { useCompanionToast } from "./companion-toast";
import type { InteractionReward } from "@/lib/interaction-rewards";
import { consumePointReward } from "@/lib/point-feedback";

export function CompanionAutoCheckin({ userId }: { userId: string }) {
  const notify = useCompanionToast();
  useEffect(() => {
    const controller = new AbortController();
    // Deferring one task lets React's development effect replay cancel the
    // first setup before sending a request. The existing endpoint is idempotent.
    const startTimer = setTimeout(async () => {
      try {
        const response = await fetch("/api/account/check-in", {
          method: "POST", headers: { "Content-Type": "application/json" }, body: "{}", signal: controller.signal,
        });
        if (response.status === 401) return;
        if (!response.ok) throw new Error("Check-in unavailable");
        const result = await response.json() as { newlyCheckedIn?: boolean; reward?: InteractionReward };
        if (!controller.signal.aborted && result.newlyCheckedIn) {
          const awarded = consumePointReward(result.reward);
          notify({ type: "success", message: "今日打卡完成", reward: awarded ? result.reward!.awardedPoints : undefined,
            priority: "low", key: awarded ? `reward:${result.reward!.rewardId}` : `checkin:${userId}` });
        }
      } catch {
        if (!controller.signal.aborted) notify({ type: "warning", message: "网页打卡暂未成功", priority: "low", key: `checkin:${userId}` });
      }
    }, 0);
    return () => {
      clearTimeout(startTimer);
      controller.abort();
    };
  }, [userId, notify]);
  return null;
}
