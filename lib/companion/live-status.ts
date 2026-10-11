import "server-only";
import { getDanmuRoomLiveStatus } from "@/lib/danmu/client";
import type { DanmuRoomLiveStatus } from "@/lib/danmu/types";
import { COMPANION_LIVE_CACHE_TTL_MS, COMPANION_ROOM_ID, type CompanionLiveStatus } from "./config";

let cache: { value: DanmuRoomLiveStatus; expiresAt: number } | null = null;
let pending: Promise<DanmuRoomLiveStatus> | null = null;

export async function getCompanionLiveAuthority(): Promise<DanmuRoomLiveStatus | null> {
  try {
    if (cache && cache.expiresAt > Date.now()) return cache.value;
    if (!pending) {
      pending = getDanmuRoomLiveStatus(COMPANION_ROOM_ID).then((value) => {
        cache = { value, expiresAt: Date.now() + COMPANION_LIVE_CACHE_TTL_MS };
        return value;
      });
    }
    const request = pending;
    try { return await request; }
    finally { if (pending === request) pending = null; }
  } catch {
    // Never reuse expired LIVE data on an upstream error; the next call can retry.
    cache = null;
    return null;
  }
}

/** Re-evaluated using database time after acquiring the user lock. */
export function companionAuthorityStatus(authority: DanmuRoomLiveStatus | null, now: Date): CompanionLiveStatus {
  if (!authority || authority.externalRoomId !== COMPANION_ROOM_ID || authority.status === "unknown"
    || !authority.observedAt || !authority.validUntil
    || Date.parse(authority.observedAt) > now.getTime()
    || !(Date.parse(authority.validUntil) > now.getTime())) return "unknown";
  return authority.status;
}
