import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import catalog from "@/data/merge-calf/characters.json";

describe("merge calf character art", () => {
  it("maps all 11 levels to unique circular portraits without collision padding", async () => {
    expect(catalog.levels.map((entry) => entry.level)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    expect(catalog.levels.map((entry) => entry.name)).toEqual(["苏三国", "詹姆苏", "无极苏", "花泽苏", "女装苏", "保安苏", "社牛苏", "赌神苏", "苏永仁", "火男苏", "苏浩南"]);
    expect(new Set(catalog.levels.map((entry) => entry.name)).size).toBe(11);
    expect(new Set(catalog.levels.map((entry) => entry.image)).size).toBe(11);
    for (const entry of catalog.levels) {
      expect(entry.image).toMatch(/^\/images\/games\/merge-calf\/characters\/cos-v1\/[a-z0-9-]+\.png$/);
      const file = path.join(process.cwd(), "public", entry.image.slice(1));
      const { data, info } = await sharp(fs.readFileSync(file)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
      expect(info.width).toBe(300);
      expect(info.height).toBe(300);
      const alpha = (x: number, y: number) => data[(y * info.width + x) * info.channels + 3];
      expect(alpha(0, 0)).toBe(0);
      expect(alpha(150, 150)).toBe(255);
      for (const [x, y] of [[0, 150], [299, 150], [150, 0], [150, 299]]) {
        expect(alpha(x, y)).toBeGreaterThan(240);
      }
    }
  });
});
