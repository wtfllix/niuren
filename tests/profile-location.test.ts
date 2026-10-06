import { describe, expect, it } from "vitest";
import { locationOptions } from "@/data/niuzai-map/location-options";
import { locationSubmitLabel, validateLocation } from "@/lib/profile-location";
import { mapProvinceData } from "@/components/niuzai-map/map-data";

describe("shared province / city whitelist", () => {
  it("has 34 Chinese provincial regions and one overseas option, without county choices", () => {
    expect(locationOptions).toHaveLength(35);
    expect(new Set(locationOptions.map((item) => item.province)).size).toBe(35);
    for (const option of locationOptions) {
      expect(new Set(option.cities).size).toBe(option.cities?.length ?? 0);
      expect(option.cities?.some((city) => city.endsWith("县") || (city.endsWith("区") && !city.endsWith("地区")))).toBeFalsy();
    }
  });
  it("accepts every choice in the shared source, including the fixed and overseas values", () => {
    for (const option of locationOptions) for (const city of option.cities ?? [option.fixedCity ?? null]) {
      const location = { province: option.province, city };
      expect(validateLocation(location)).toEqual(location);
    }
  });
  it.each([
    { province: "广东省", city: "上海市" }, { province: "台湾", city: "台北市" },
    { province: "台湾省", city: "深圳市" }, { province: "香港特别行政区", city: "九龙" },
    { province: "澳门特别行政区", city: "台北市" }, { province: "country", city: "台北市" },
    { province: "广东省", city: null }, { province: "广东省", city: "深圳市", district: "南山区" },
    null, [], "广东省", { province: "广东省", city: 1 },
  ])("rejects invalid or extra location data %j", (location) => expect(validateLocation(location)).toBeNull());
  it("normalizes any overseas city to null", () => {
    expect(validateLocation({ province: "海外", city: "东京" })).toEqual({ province: "海外", city: null });
    expect(validateLocation({ province: "海外" })).toEqual({ province: "海外", city: null });
  });
  it.each([
    ["广东省", "深圳市", "点亮深圳"], ["上海市", "上海市", "点亮上海"],
    ["台湾省", "台北市", "点亮台北"], ["香港特别行政区", "香港", "点亮香港"],
    ["澳门特别行政区", "澳门", "点亮澳门"], ["海外", null, "点亮海外"],
    ["广东省", null, "点亮地图"], [null, null, "点亮地图"],
  ])("labels %s / %s as %s", (province, city, expected) => expect(locationSubmitLabel({ province, city })).toBe(expected));
  it("maps canonical Chinese regions to SVG labels and keeps overseas separate", () => {
    const data = mapProvinceData({
      provinceStats: [{ province: "台湾省", count: 12 }, { province: "香港特别行政区", count: 8 }, { province: "澳门特别行政区", count: 4 }],
      cityStats: [{ province: "台湾省", city: "台北市", count: 5 }], overseasCount: 20,
    });
    expect(data.find((item) => item.province === "台湾")).toMatchObject({ count: 12, topCities: [{ city: "台北市", count: 5 }] });
    expect(data.find((item) => item.province === "香港")?.count).toBe(8);
    expect(data.find((item) => item.province === "澳门")?.count).toBe(4);
    expect(data.some((item) => item.province === "海外")).toBe(false);
  });
});
