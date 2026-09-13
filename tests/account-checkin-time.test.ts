import { describe, expect, it } from "vitest";
import { getShanghaiDateString } from "@/lib/account-checkin-time";

describe("Shanghai check-in dates", () => {
  it("keeps the day through 23:59 in Shanghai", () => {
    expect(getShanghaiDateString(new Date("2026-09-13T15:59:00.000Z"))).toBe("2026-09-13");
  });

  it("changes day at 00:01 in Shanghai even while UTC is yesterday", () => {
    expect(getShanghaiDateString(new Date("2026-09-13T16:01:00.000Z"))).toBe("2026-09-14");
  });

  it("uses Shanghai rather than the process timezone", () => {
    expect(getShanghaiDateString(new Date("2026-09-13T23:30:00.000Z"))).toBe("2026-09-14");
    expect(getShanghaiDateString(new Date("2026-09-14T00:30:00.000Z"))).toBe("2026-09-14");
  });
});
