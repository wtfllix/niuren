import { describe, expect, it } from "vitest";
import { formatHonorDate } from "@/lib/account-honors";

describe("formatHonorDate", () => {
  it("formats UTC timestamps in Asia/Shanghai timezone as YYYY.MM.DD", () => {
    expect(formatHonorDate("2026-09-12T08:00:00.000Z")).toBe("2026.09.12");
    // 16:30 UTC is 00:30 next day in Asia/Shanghai (UTC+8)
    expect(formatHonorDate("2026-11-20T16:30:00.000Z")).toBe("2026.11.21");
    expect(formatHonorDate("2025-12-31T16:00:00.000Z")).toBe("2026.01.01");
  });

  it("returns null for missing, empty, or invalid timestamps", () => {
    expect(formatHonorDate(null)).toBeNull();
    expect(formatHonorDate(undefined)).toBeNull();
    expect(formatHonorDate("")).toBeNull();
    expect(formatHonorDate("   ")).toBeNull();
    expect(formatHonorDate("not-a-valid-date")).toBeNull();
  });
});
