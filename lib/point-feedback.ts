import type { InteractionReward } from "./interaction-rewards";

export const POINT_REWARD_EVENT = "niu:point-reward";
export const POINT_BALANCE_EVENT = "niu:point-balance";
export type PointFeedback = { key: string; message: string; amount: number };
const consumed = new Set<string>();

/** Consume only a server-confirmed award; never infer one from an action. */
export function consumePointReward(reward?: InteractionReward) {
  if (!reward || !reward.rewardId || !Number.isSafeInteger(reward.awardedPoints) || reward.awardedPoints <= 0) return false;
  const key = `reward:${reward.rewardId}`;
  if (consumed.has(key)) return false;
  consumed.add(key);
  if (typeof window !== "undefined") window.dispatchEvent(new Event(POINT_BALANCE_EVENT));
  return true;
}

export function notifyPointReward(reward: InteractionReward | undefined, message: string) {
  if (typeof window === "undefined" || !consumePointReward(reward)) return false;
  window.dispatchEvent(new CustomEvent<PointFeedback>(POINT_REWARD_EVENT, {
    detail: { key: `reward:${reward!.rewardId}`, message, amount: reward!.awardedPoints },
  }));
  return true;
}
