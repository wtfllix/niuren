import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { chinaMapViewBox, chinaMaritimePath, chinaPaths } from "@/data/niuzai-map/china-paths";
import { provinces } from "@/components/niuzai-map/provinces";
import { locationOptions } from "@/data/niuzai-map/location-options";

const source = JSON.parse(readFileSync("data/niuzai-map/source/china-province-full.geojson", "utf8")) as {
  features: { properties: { adcode: string | number }; geometry: { type: string; coordinates: number[][][] | number[][][][] } }[];
};
const rings = (path: string) => path.split("Z").filter((ring) => ring.trim()).map((ring) =>
  [...ring.matchAll(/[ML](-?[\d.]+),(-?[\d.]+)/g)].map((match) => [Number(match[1]), Number(match[2])])
);
function contains(code: string, longitude: number, latitude: number) {
  const shape = chinaPaths.find((item) => item.code === code)!;
  const x = longitude * 14.7 - 1050.45;
  const y = 872.235 - latitude * 15.9;
  return rings(shape.d).reduce((inside, ring) => {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i]; const [xj, yj] = ring[j];
      if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }, false);
}

describe("China map territorial geometry", () => {
  it("renders exactly the same 34 Chinese provincial regions as routes and profile choices", () => {
    expect(chinaPaths).toHaveLength(34);
    expect(new Set(chinaPaths.map((shape) => shape.code)).size).toBe(34);
    expect(chinaPaths.map((shape) => shape.code).sort()).toEqual(provinces.map((region) => region.code).sort());
    expect(provinces.map((region) => region.fullName).sort()).toEqual(locationOptions.filter((option) => option.province !== "海外").map((option) => option.province).sort());
  });

  it("retains every original ring and vertex, including all islands and maritime segments", () => {
    for (const feature of source.features) {
      const code = String(feature.properties.adcode);
      const path = code === "100000_JD" ? chinaMaritimePath : chinaPaths.find((shape) => shape.code === code)!.d;
      const original = feature.geometry.type === "Polygon" ? feature.geometry.coordinates as number[][][] : (feature.geometry.coordinates as number[][][][]).flat();
      expect(rings(path).map((ring) => ring.length), code).toEqual(original.map((ring) => ring.length));
    }
    expect(rings(chinaPaths.find((shape) => shape.code === "460000")!.d)).toHaveLength(133);
    expect(rings(chinaPaths.find((shape) => shape.code === "710000")!.d)).toHaveLength(14);
    expect(rings(chinaMaritimePath)).toHaveLength(10);
  });

  it.each([
    ["650000", 79.5, 35, "阿克赛钦"], ["540000", 94, 28, "藏南"],
    ["710000", 121, 23.7, "台湾岛"], ["710000", 123.47, 25.74, "钓鱼岛"],
    ["710000", 124.56, 25.91, "赤尾屿"], ["710000", 119.617, 23.556, "澎湖列岛"],
    ["460000", 109.5, 19, "海南岛"],
  ])("keeps %s / %s,%s (%s) inside its provincial geometry", (code, longitude, latitude) => {
    expect(contains(code, longitude, latitude)).toBe(true);
  });

  it("fits every coordinate inside the canvas, including the southernmost islands and sea segments", () => {
    const [left, top, width, height] = chinaMapViewBox.split(" ").map(Number);
    const points = [...chinaPaths.map((shape) => shape.d), chinaMaritimePath].flatMap((path) => rings(path).flat());
    for (const [x, y] of points) {
      expect(x).toBeGreaterThan(left); expect(x).toBeLessThan(left + width);
      expect(y).toBeGreaterThan(top); expect(y).toBeLessThan(top + height);
    }
    const hainan = rings(chinaPaths.find((shape) => shape.code === "460000")!.d).flat();
    expect(Math.max(...hainan.map((point) => point[1]))).toBeGreaterThan(810);
  });
});
