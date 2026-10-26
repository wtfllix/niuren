import { chromium, expect } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { execFileSync } from "node:child_process";
const baseURL = process.env.MERGE_CALF_UI_URL || "http://127.0.0.1:3000";
const artifacts = process.env.MERGE_CALF_ARTIFACTS || "artifacts/merge-calf-bomb";
const videoDir = "/tmp/niuren-merge-calf-bomb-recording";
await mkdir(artifacts, { recursive: true }); await mkdir(videoDir, { recursive: true });
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 430, height: 900 }, recordVideo: { dir: videoDir, size: { width: 430, height: 900 } } });
const videoStarted = Date.now(); const page = await context.newPage(); const errors = [];
page.on("pageerror", error => errors.push(error.message));
try {
  await page.addInitScript(() => {
    const random = crypto.getRandomValues.bind(crypto);
    crypto.getRandomValues = array => array instanceof Uint32Array && array.length === 4 ? array.fill(123) : random(array);
  });
  await page.goto(`${baseURL}/games/merge-calf`);
  await page.getByRole("button", { name: "开始游戏", exact: true }).click();
  const canvas = page.locator('[data-testid="calf-board"]'), box = await canvas.boundingBox();
  const button = page.getByTestId("calf-clear-button");
  const score = async () => Number(await page.getByTestId("calf-score").textContent());
  const queue = async () => [await canvas.getAttribute("data-current"), await canvas.getAttribute("data-next")];
  for (let i = 0; i < 22; i++) {
    await canvas.click({ position: { x: box.width * (.12 + .76 * ((i * 73) % 101) / 100), y: 70 } });
    await page.waitForTimeout(460);
  }
  await page.waitForTimeout(1000);
  const cutStart = Math.max(0, (Date.now() - videoStarted) / 1000 - .6);
  const heldQueue = await queue(); const before = await score();
  await page.waitForTimeout(1000);
  await button.click(); await expect(button).toContainText("炸弹已就绪");
  await page.screenshot({ path: `${artifacts}/bomb-demo-armed.png` });
  await page.waitForTimeout(1200);
  await page.mouse.move(box.x + box.width * .2, box.y + box.height * .25);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * .6, box.y + box.height * .25, { steps: 32 });
  await page.waitForTimeout(800); await page.mouse.up();
  await expect(canvas).toHaveAttribute("data-bomb", "flying");
  await page.waitForTimeout(100); await page.screenshot({ path: `${artifacts}/bomb-demo-falling.png` });
  await expect(canvas).toHaveAttribute("data-bomb", "idle", { timeout: 15000 });
  expect(await queue()).toEqual(heldQueue);
  await page.screenshot({ path: `${artifacts}/bomb-demo-restored.png` });
  const afterExplosion = await score(); expect(afterExplosion).toBeGreaterThan(before);
  await page.waitForTimeout(2300);
  await canvas.click({ position: { x: box.width * .55, y: 80 } });
  await page.waitForTimeout(2200);
  expect((await queue())[0]).toBe(heldQueue[1]); expect(errors).toEqual([]);
  const video = page.video(); await context.close();
  const source = await video.path(); const target = `${artifacts}/bomb-demo.mp4`;
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-ss", String(cutStart), "-i", source, "-c:v", "libx264", "-preset", "veryfast", "-pix_fmt", "yuv420p", "-movflags", "+faststart", target]);
  console.log(JSON.stringify({ target, heldQueue, before, afterExplosion, errors }, null, 2));
} finally { await browser.close(); }
