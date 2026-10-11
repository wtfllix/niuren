import { getShanghaiDateString } from "@/lib/account-checkin-time";
import { safeDecimalNumber } from "@/lib/danmu/schemas";
import { COMPANION_MAX_GAP_SECONDS, COMPANION_POINT_SECONDS, type CompanionLiveStatus } from "./config";

export function companionSafeInteger(value: string | number) {
  // Match the project's decimal-string + safe-integer pattern; fail before COMMIT.
  const result = safeDecimalNumber(String(value), "companion counter");
  if (result < 0) throw new Error("Invalid companion counter");
  return result;
}

export function eligibleCompanionSeconds(cursor: Date | null, previous: CompanionLiveStatus | null, current: CompanionLiveStatus, now: Date) {
  const gap = cursor ? (now.getTime() - cursor.getTime()) / 1000 : 0;
  return previous === "live" && current === "live" && gap > 0 && gap <= COMPANION_MAX_GAP_SECONDS
    ? Math.floor(gap) : 0;
}

/** At most MAX_GAP seconds: split whole seconds and award on the threshold's date. */
export function splitCompanionInterval(start: Date, seconds: number, remainder: number) {
  if (!Number.isInteger(seconds) || seconds < 0 || seconds > COMPANION_MAX_GAP_SECONDS
    || !Number.isInteger(remainder) || remainder < 0 || remainder >= COMPANION_POINT_SECONDS) {
    throw new Error("Invalid companion interval");
  }
  const daily = new Map<string, { date: string; seconds: number; points: number }>();
  const bucket = (date: string) => {
    let value = daily.get(date);
    if (!value) { value = { date, seconds: 0, points: 0 }; daily.set(date, value); }
    return value;
  };
  let earnedPoints = 0;
  for (let second = 0; second < seconds; second++) {
    // A whole second belongs to the day it completes in (half-open time interval).
    const completedAt = start.getTime() + (second + 1) * 1000;
    bucket(getShanghaiDateString(new Date(completedAt - 1))).seconds++;
    remainder++;
    if (remainder === COMPANION_POINT_SECONDS) {
      remainder = 0;
      earnedPoints++;
      // A threshold reached exactly at midnight is earned on the new business day.
      bucket(getShanghaiDateString(new Date(completedAt))).points++;
    }
  }
  return { daily: [...daily.values()].sort((a, b) => a.date.localeCompare(b.date)), remainder, earnedPoints };
}
