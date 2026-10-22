import { describe, expect, it } from "vitest";
import { NIU_RESIDENCES, isValidNiuAddress, mapResidenceAddress, randomNiuResidence } from "@/lib/account-residences";

describe("NIU residences", () => {
  it("includes the curated hardcoded residences", () => {
    expect(NIU_RESIDENCES).toContain("童话小镇");
    for (const residence of NIU_RESIDENCES) expect(isValidNiuAddress(residence, null, null)).toBe(true);
  });

  it("formats a map location as a permit address snapshot", () => {
    expect(mapResidenceAddress("浙江省", "杭州市")).toBe("浙江省杭州市");
    expect(mapResidenceAddress("北京市", "北京市")).toBe("北京市");
    expect(mapResidenceAddress("香港特别行政区", "香港")).toBe("香港");
    expect(mapResidenceAddress("海外", null)).toBe("海外");
    expect(mapResidenceAddress(null, "杭州市")).toBeNull();
  });

  it("only accepts a map address that matches the account location", () => {
    expect(isValidNiuAddress("浙江省杭州市", "浙江省", "杭州市")).toBe(true);
    expect(isValidNiuAddress("浙江省杭州市", "广东省", "深圳市")).toBe(false);
    expect(isValidNiuAddress("未知住址", "浙江省", "杭州市")).toBe(false);
  });

  it("never shuffles back to the same residence", () => {
    for (let index = 0; index < 20; index += 1) expect(randomNiuResidence("童话小镇")).not.toBe("童话小镇");
  });
});
