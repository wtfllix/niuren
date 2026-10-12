import { describe, expect, it } from "vitest";
import { INITIAL_COMPANION_VIEW, type CompanionView } from "@/lib/companion/browser-client";
import { companionCowCopy, companionMood, companionStatus, formatCompanionBroadcast } from "@/components/companion/companion-presentation";

describe("companion display copy", () => {
  it.each([
    [0, "本场刚刚开始陪伴"], [59, "本场刚刚开始陪伴"], [60, "本场已经一起待了 1 分钟"],
    [1139, "本场已经一起待了 18 分钟"], [3599, "本场已经一起待了 59 分钟"],
    [3600, "本场已经一起待了 1 小时"], [8280, "本场已经一起待了 2 小时 18 分钟"],
  ])("formats %i seconds without a ticking seconds display", (seconds, text) => {
    expect(formatCompanionBroadcast(seconds)).toBe(text);
  });

  const view: CompanionView = { ...INITIAL_COMPANION_VIEW, loading: false, sessionId: "browser-session", confirmedAt: 1000 };
  it.each(["live", "offline", "unknown"] as const)("maps a fresh %s authority without changing it", (liveStatus) => {
    const input = { ...view, liveStatus };
    const before = structuredClone(input);
    expect(companionMood(input, 2000)).toBe(liveStatus);
    expect(input).toEqual(before);
  });
  it("keeps a persistent unknown state neutral instead of claiming active credit", () => {
    expect(companionStatus[companionMood(view, 76_000)]).toBe("今天也一起待着");
    expect(companionCowCopy.unknown).toEqual({ title: "留个位置，一起长大", detail: "在这里陪你慢慢看直播" });
  });
  it("shows reconnecting once the existing 75-second freshness bound is exceeded", () => {
    expect(companionMood(view, 76_001)).toBe("reconnecting");
  });
  it.each([
    { pausedAt: 2000 }, { needsRecovery: true }, { message: "connection interrupted" },
  ])("uses the existing failure state for reconnecting: %j", (failure) => {
    expect(companionMood({ ...view, ...failure }, 3000)).toBe("reconnecting");
  });
  it("distinguishes initial session creation from a failed creation", () => {
    expect(companionMood(INITIAL_COMPANION_VIEW, 0)).toBe("initializing");
    expect(companionMood({ ...INITIAL_COMPANION_VIEW, loading: false, message: "failed" }, 0)).toBe("reconnecting");
  });
  it("uses present-tense cow copy with no time or currency repeated", () => {
    expect(companionCowCopy.live).toEqual({ title: "今天也一起看吧", detail: "我就在这里陪你慢慢看" });
    expect(companionCowCopy.offline).toEqual({ title: "我先在这里等着", detail: "开播以后，我们继续一起待着" });
    for (const copy of Object.values(companionCowCopy)) {
      expect(`${copy.title}${copy.detail}`).not.toMatch(/积分|分钟|累计|功能正在准备中/);
    }
  });
});
