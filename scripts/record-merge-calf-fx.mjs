import { chromium } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { execFileSync } from "node:child_process";

const baseURL = process.env.MERGE_CALF_UI_URL || "http://127.0.0.1:5055";
const artifacts = "/home/lx/niuren/artifacts";
const videoDir = "/tmp/niuren-merge-calf-recording";
await mkdir(videoDir, { recursive: true });
await mkdir(artifacts, { recursive: true });

const browser = await chromium.launch();
const context = await browser.newContext({
  viewport: { width: 430, height: 900 },
  recordVideo: { dir: videoDir, size: { width: 430, height: 900 } },
});
const page = await context.newPage();
const errors = [];
page.on("pageerror", (error) => errors.push(error.message));
await page.addInitScript(() => {
  const original = crypto.getRandomValues.bind(crypto);
  crypto.getRandomValues = (array) => array instanceof Uint32Array && array.length === 4 ? array.fill(123) : original(array);
  window.__calfCombos = [];
  window.__calfPending = null;
  window.__calfSprites = 0;
  window.__calfSpriteNames = [];
  const originalDraw = CanvasRenderingContext2D.prototype.drawImage;
  CanvasRenderingContext2D.prototype.drawImage = function (image, ...rest) {
    const src = image && typeof image.src === "string" ? image.src : "";
    if (src.includes("/effects/combo-v1/")) {
      window.__calfSprites++;
      const name = src.split("/").pop().replace(".png", "");
      if (!window.__calfSpriteNames.includes(name)) window.__calfSpriteNames.push(name);
      if (name === "combo-label") {
        if (window.__calfPending) window.__calfCombos.push(window.__calfPending.join("+"));
        window.__calfPending = [name];
      } else if (window.__calfPending && (name === "multiply" || name.startsWith("digit-"))) {
        window.__calfPending.push(name);
      }
    }
    return originalDraw.call(this, image, ...rest);
  };
});
await page.goto(`${baseURL}/games/merge-calf`);
await page.getByRole("button", { name: "开始游戏", exact: true }).waitFor();
await page.waitForTimeout(900);
await page.getByRole("button", { name: "开始游戏", exact: true }).click();
const box = await page.locator('[data-testid="calf-board"]').boundingBox();
const readCombos = () => page.evaluate(() => [...new Set(window.__calfCombos)]);
const countOf = (sequence) => Number(sequence.split("+").filter((part) => part.startsWith("digit-")).map((part) => part.slice(6)).join(""));
let played = 0;
for (; played < 100; played++) {
  if (await page.getByText("牛棚装满啦", { exact: true }).count()) break;
  await page.mouse.click(box.x + box.width * (0.08 + 0.84 * ((played * 73) % 101) / 100), box.y + Math.min(100, box.height / 2));
  await page.waitForTimeout(430);
  if (played > 20 && played % 4 === 0) {
    const combos = await readCombos();
    const max = Math.max(0, ...combos.map(countOf));
    if (combos.length >= 4 && max >= 5) break;
  }
}
await page.screenshot({ path: `${artifacts}/merge-calf-combo-high.png` });
await page.waitForTimeout(1100);
const combos = await readCombos();
const spriteNames = await page.evaluate(() => window.__calfSpriteNames);
const maxCombo = Math.max(0, ...combos.map(countOf));
if (maxCombo >= 5 && !spriteNames.includes("burst-rays")) throw new Error("burst-rays was not drawn at 5+ combo");
const score = await page.locator('[data-testid="calf-score"]').textContent();
await page.screenshot({ path: `${artifacts}/merge-calf-combo-poster.png` });
const video = page.video();
await context.close();
await browser.close();
const source = await video.path();
const target = `${artifacts}/merge-calf-combo-fx.mp4`;
execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-i", source, "-c:v", "libx264", "-preset", "veryfast", "-pix_fmt", "yuv420p", "-movflags", "+faststart", target]);
console.log(JSON.stringify({ target, combos, comboTotals: [...new Set(combos.map(countOf))], spriteNames, score, played, errors }, null, 2));
