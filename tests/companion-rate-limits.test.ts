import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { consumeCompanionLimit } from "@/lib/companion/rate-limits";

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-10-10T04:00:00Z"));
  global.niurenCompanionLimits?.clear();
  global.niurenCompanionLimitSweepAt = 0;
});
afterEach(() => vi.useRealTimers());

describe("companion independent in-memory throttling", () => {
  it("permits 100 simultaneous window/retry requests and rejects past the user limit", () => {
    for (let i = 0; i < 180; i++) consumeCompanionLimit("heartbeat", "user-a", "ip-a");
    expect(() => consumeCompanionLimit("heartbeat", "user-a", "ip-a")).toThrowError(expect.objectContaining({ status: 429 }));
    expect(() => consumeCompanionLimit("heartbeat", "user-b", "ip-a")).not.toThrow();
    vi.setSystemTime(Date.now() + 60_000);
    expect(() => consumeCompanionLimit("heartbeat", "user-a", "ip-a")).not.toThrow();
  });
  it("enforces per-IP protection across different users", () => {
    for (let i = 0; i < 600; i++) consumeCompanionLimit("heartbeat", `user-${i}`, "shared-ip");
    expect(() => consumeCompanionLimit("heartbeat", "new-user", "shared-ip")).toThrowError(expect.objectContaining({ code: "COMPANION_RATE_LIMITED" }));
    expect(() => consumeCompanionLimit("heartbeat", "new-user", "another-ip")).not.toThrow();
  });
  it("uses separate action quotas", () => {
    for (let i = 0; i < 30; i++) consumeCompanionLimit("create", "user", "ip");
    expect(() => consumeCompanionLimit("create", "user", "ip")).toThrow();
    expect(() => consumeCompanionLimit("heartbeat", "user", "ip")).not.toThrow();
    expect(() => consumeCompanionLimit("end", "user", "ip")).not.toThrow();
  });
});
