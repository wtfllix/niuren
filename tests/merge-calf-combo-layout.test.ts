import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { COMBO_LAYOUT, COMBO_RAY, comboLayout, comboRayPlacement } from "@/lib/merge-calf/browser/combo-layout";

const manifest = JSON.parse(readFileSync(new URL("../public/images/games/merge-calf/effects/combo-v1/manifest.json", import.meta.url), "utf8"));
const sizes = new Map<string, { width: number; height: number }>(manifest.assets.map((asset: { id: string; width: number; height: number }) => [asset.id, { width: asset.width, height: asset.height }]));
const aspect = (id: string) => sizes.get(id) ?? null;

describe("combo sprite layout", () => {
  it.each([2, 5, 10, 12, 100, 999])("fits %i within the board and keeps bottom alignment", (count) => {
    const layout = comboLayout(count, aspect);
    expect(layout).not.toBeNull();
    expect(layout!.width).toBeLessThanOrEqual(480 * COMBO_LAYOUT.maxWidthRatio + 0.001);
    expect(layout!.height).toBeLessThanOrEqual(COMBO_LAYOUT.maxHeight + 0.001);
    expect(layout!.height).toBeGreaterThan(COMBO_LAYOUT.maxHeight - 0.001);
    for (const part of layout!.parts) {
      expect(part.y + part.height).toBeCloseTo(layout!.height, 5);
      const source = sizes.get(part.id)!;
      expect(part.width / part.height).toBeCloseTo(source.width / source.height, 4);
    }
  });

  it("composes the label, multiply sign and one proportional sprite per digit", () => {
    expect(comboLayout(2, aspect)!.parts.map((part) => part.id)).toEqual(["combo-label", "multiply", "digit-2"]);
    expect(comboLayout(12, aspect)!.parts.map((part) => part.id)).toEqual(["combo-label", "multiply", "digit-1", "digit-2"]);
    expect(comboLayout(100, aspect)!.parts.map((part) => part.id)).toEqual(["combo-label", "multiply", "digit-1", "digit-0", "digit-0"]);
    const parts = comboLayout(100, aspect)!.parts;
    const zero = parts.filter((part) => part.id === "digit-0");
    const one = parts.find((part) => part.id === "digit-1")!;
    expect(zero).toHaveLength(2);
    expect(zero[0].width).not.toBeCloseTo(one.width, 2);
  });

  it("keeps larger counts readable by width instead of overflowing", () => {
    const two = comboLayout(12, aspect)!;
    const three = comboLayout(123, aspect)!;
    const long = comboLayout(123456, aspect)!;
    expect(three.width).toBeGreaterThan(two.width);
    expect(three.width).toBeLessThanOrEqual(480 * COMBO_LAYOUT.maxWidthRatio + 0.001);
    expect(long.height).toBeLessThan(COMBO_LAYOUT.maxHeight);
    expect(long.width).toBeLessThanOrEqual(480 * COMBO_LAYOUT.maxWidthRatio + 0.001);
  });

  it.each([2, 5, 12, 100])("attaches the rays to the last digit's visible right edge for %i", (count) => {
    const layout = comboLayout(count, aspect)!;
    const digit = layout.parts.at(-1)!;
    const rays = comboRayPlacement(layout, 289 / 256)!;
    expect(rays).not.toBeNull();
    expect(rays.gap).toBeCloseTo(digit.height * COMBO_RAY.gapRatio, 5);
    expect(rays.x - rays.width / 2).toBeCloseTo(digit.x + digit.width + rays.gap, 5);
    expect(rays.y).toBeLessThan(-digit.height);
    expect(rays.y + rays.height / 2).toBeLessThan(-digit.height * 0.5);
    expect(rays.width / rays.height).toBeCloseTo(289 / 256, 4);
    expect(rays.x + rays.width / 2).toBeLessThan(480 / 2 - 8);
  });

  it("hides the rays instead of pushing them back over the digits on overflow", () => {
    const layout = comboLayout(100, aspect)!;
    expect(comboRayPlacement(layout, 289 / 256, 360)).toBeNull();
    expect(comboRayPlacement(layout, 289 / 256)).not.toBeNull();
  });

  it("returns null when any sprite is unavailable", () => {
    expect(comboLayout(12, () => null)).toBeNull();
    expect(comboLayout(12, (id) => id === "digit-1" ? null : aspect(id))).toBeNull();
  });
});
