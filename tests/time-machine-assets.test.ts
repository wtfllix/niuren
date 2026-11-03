import { describe, expect, it } from "vitest";
import sharp from "sharp";

describe("delivered cow pilot views", () => {
  for (const view of ["front", "back", "fly"]) {
    it(`${view} has a real transparent 1024px canvas and safe margins`, async () => {
      const path = `public/images/time-machine/time-machine-${view}.webp`;
      const metadata = await sharp(path).metadata();
      expect(metadata.width).toBe(1024);
      expect(metadata.height).toBe(1024);
      expect(metadata.hasAlpha).toBe(true);
      const { data, info } = await sharp(path).raw().toBuffer({ resolveWithObject: true });
      let visible = 0, clear = 0;
      let left = 1024, right = 0, top = 1024, bottom = 0;
      for (let y = 0; y < info.height; y++) for (let x = 0; x < info.width; x++) {
        const alpha = data[(y * info.width + x) * 4 + 3];
        if (alpha === 0) clear++;
        if (alpha > 8) { visible++; left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y); }
      }
      expect(visible).toBeGreaterThan(150000);
      expect(clear).toBeGreaterThan(200000);
      const margin = Math.min(left, top, 1023 - right, 1023 - bottom);
      expect(margin).toBeGreaterThanOrEqual(50);
      expect(margin).toBeLessThanOrEqual(90);
    });
  }
});
