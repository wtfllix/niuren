export const COMPANION_ROOM_ID = "116864";
export const COMPANION_POINT_SECONDS = 60;
export const COMPANION_HEARTBEAT_INTERVAL_SECONDS = 30;
export const COMPANION_MAX_GAP_SECONDS = 75;
export const COMPANION_POINT_RULE_VERSION = 1;
export const COMPANION_LIVE_CACHE_TTL_MS = 5_000;
export const COMPANION_BODY_MAX_BYTES = 1_024;

export type CompanionLiveStatus = "live" | "offline" | "unknown";

export type CompanionBroadcast = { id: string; companionSeconds: number };

export class CompanionError extends Error {
  constructor(message: string, public status = 400, public code = "COMPANION_INVALID_REQUEST", public ackSeq?: number) {
    super(message);
  }
}

export type CompanionStats = {
  todayCompanionSeconds: number;
  totalCompanionSeconds: number;
  todayEarnedPoints: number;
  lifetimeEarnedPoints: number;
  availablePoints: number;
};
