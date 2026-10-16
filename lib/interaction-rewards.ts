export type InteractionRewardSource = "daily_checkin" | "event_rating" | "event_comment" | "niuren_note";
export const FIRST_NOTE_REWARD_TARGET = "first";
export type InteractionReward = {
  awardedPoints: number;
  rewardId: string | null;
  availablePoints?: number;
};
export const NO_INTERACTION_REWARD: InteractionReward = { awardedPoints: 0, rewardId: null };
export const INTERACTION_RULE_VERSION = 1;

/** Shared contract with scripts/sql/interaction-points/00-structure.sql. */
export function interactionRewardRule(source: InteractionRewardSource, target: string) {
  if (!target.trim()) throw new Error("Missing reward target");
  if (source === "daily_checkin") {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(target) || !Number.isFinite(Date.parse(`${target}T00:00:00Z`))
      || new Date(`${target}T00:00:00Z`).toISOString().slice(0, 10) !== target) throw new Error("Invalid reward date");
    return { amount: 10, referenceId: `day:${target}` };
  }
  if (source === "event_rating" || source === "event_comment") return { amount: 20, referenceId: `event:${target}` };
  if (source === "niuren_note" && target === FIRST_NOTE_REWARD_TARGET) return { amount: 20, referenceId: FIRST_NOTE_REWARD_TARGET };
  throw new Error("Unsupported reward source");
}
