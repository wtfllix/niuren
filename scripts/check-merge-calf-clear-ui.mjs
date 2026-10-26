import { chromium, expect } from "@playwright/test";
import { mkdir } from "node:fs/promises";

const baseURL = process.env.MERGE_CALF_UI_URL || "http://127.0.0.1:3000";
const artifacts = process.env.MERGE_CALF_ARTIFACTS || "artifacts/merge-calf-bomb";
await mkdir(artifacts, { recursive: true });
const browser = await chromium.launch();
const report = [];
try {
  const context = await browser.newContext({ viewport: { width: 430, height: 900 }, hasTouch: true });
  const page = await context.newPage();
  const errors = [], writes = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("request", req => { if (!["GET", "HEAD"].includes(req.method())) writes.push(new URL(req.url()).pathname); });
  await page.addInitScript(() => {
    const random = crypto.getRandomValues.bind(crypto);
    crypto.getRandomValues = array => array instanceof Uint32Array && array.length === 4 ? array.fill(123) : random(array);
  });
  await page.goto(`${baseURL}/games/merge-calf`);
  await page.getByRole("dialog", { name: "先玩个明白", exact: true }).getByRole("button", { name: "先看看", exact: true }).click();
  await page.getByRole("button", { name: "开始游戏", exact: true }).waitFor();
  await page.clock.install();
  await page.getByRole("button", { name: "开始游戏", exact: true }).click();
  const initialWrites = writes.length;
  const canvas = page.locator('[data-testid="calf-board"]'), button = page.getByTestId("calf-clear-button");
  const box = await canvas.boundingBox();
  const score = async () => Number(await page.getByTestId("calf-score").textContent());
  const queue = async () => [await canvas.getAttribute("data-current"), await canvas.getAttribute("data-next")];
  const uses = async () => Number(await canvas.getAttribute("data-bomb-uses"));
  const touch = await context.newCDPSession(page);
  const point = (x, y = .2) => ({ x: box.x + box.width * x, y: box.y + box.height * y });
  const sendTouch = (type, points) => touch.send("Input.dispatchTouchEvent", { type, touchPoints: points.map((p, i) => ({ ...p, id: i + 1 })) });
  let drops = 0;
  async function dropMany(count) {
    for (let i = 0; i < count; i++) {
      await expect(page.getByText("牛棚装满啦", { exact: true })).toHaveCount(0);
      await canvas.click({ position: { x: box.width * (.12 + .76 * ((drops++ * 73) % 101) / 100), y: Math.min(80, box.height / 3) }, force: true });
      await page.clock.runFor(650);
    }
  }
  // Loading and cancelling keeps both queue entries and the opportunity.
  const first = await queue();
  await button.click();
  await expect(button).toContainText("炸弹已就绪");
  await expect(page.getByTestId("clear-aim-layer")).toHaveCount(0);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(await queue()).toEqual(first); expect(await uses()).toBe(0);
  await button.click(); expect(await queue()).toEqual(first); expect(await uses()).toBe(0);

  // Already falling calves continue moving while the bomb is loaded.
  await canvas.click({ position: { x: box.width * .5, y: 60 } }); await page.clock.runFor(60);
  await button.click();
  const beforeMoving = await canvas.evaluate(el => el.toDataURL());
  await page.clock.runFor(150);
  expect(await canvas.evaluate(el => el.toDataURL())).not.toBe(beforeMoving);
  await expect(button).toContainText("炸弹已就绪");
  // Pause before launch preserves the opportunity and restores the normal preview.
  await page.evaluate(() => window.dispatchEvent(new Event("blur")));
  await expect(page.getByRole("button", { name: "继续游戏", exact: true })).toBeVisible();
  expect(await uses()).toBe(0);
  await page.getByRole("button", { name: "继续游戏", exact: true }).click();
  await expect(button).toHaveAttribute("data-state", "ready");
  await dropMany(34);

  for (const [index, price] of [0, 50, 100, 150].entries()) {
    if (price) {
      for (let i = 0; await score() < price && i < 150; i++) await dropMany(1);
      expect(await score()).toBeGreaterThanOrEqual(price);
      await expect(button).toContainText(`购买 · ${price}分`);
    }
    const beforeBuy = await score(); const heldQueue = await queue();
    await button.click();
    expect(await score()).toBe(beforeBuy - price);
    await expect(button).toHaveAttribute("data-state", "armed");
    // Cancel/reload retains a paid opportunity, without a second deduction.
    await button.click(); expect(await score()).toBe(beforeBuy - price);
    await expect(button).toHaveAttribute("data-state", "ready");
    await button.click(); expect(await score()).toBe(beforeBuy - price);
    expect(await queue()).toEqual(heldQueue); expect(await uses()).toBe(index);

    // A cancelled gesture and a multi-touch gesture cannot launch anything.
    await sendTouch("touchStart", [point(.2)]); await sendTouch("touchCancel", []);
    await page.clock.runFor(20); await expect(canvas).toHaveAttribute("data-bomb", "armed");
    await sendTouch("touchStart", [point(.2)]);
    await sendTouch("touchStart", [point(.2), point(.7)]);
    await sendTouch("touchEnd", []);
    await page.clock.runFor(20); expect(await uses()).toBe(index);

    if (index % 2 === 0) {
      await sendTouch("touchStart", [point(.2)]);
      await sendTouch("touchMove", [point(.5)]);
      expect(await uses()).toBe(index);
      await sendTouch("touchEnd", []);
    } else {
      await page.mouse.click(point(.5).x, point(.5).y);
    }
    await page.clock.runFor(20);
    expect(await uses()).toBe(index + 1); expect(await queue()).toEqual(heldQueue);
    await expect(button).toBeDisabled(); await expect(canvas).toHaveAttribute("data-bomb", "flying");
    if (index === 0) {
      await page.getByRole("button", { name: "暂停", exact: true }).click();
      const frozen = await canvas.evaluate(el => el.toDataURL()); const frozenScore = await score();
      await page.clock.runFor(20000);
      expect(await canvas.evaluate(el => el.toDataURL())).toBe(frozen); expect(await score()).toBe(frozenScore);
      await expect(canvas).toHaveAttribute("data-bomb", "flying");
      await page.getByRole("button", { name: "继续游戏", exact: true }).click();
    }
    const beforeExplosion = await score();
    await page.clock.runFor(3500);
    await expect(canvas).toHaveAttribute("data-bomb", "idle");
    expect(await uses()).toBe(index + 1); expect(await queue()).toEqual(heldQueue);
    expect(await score()).toBeGreaterThan(beforeExplosion);
    await page.screenshot({ path: `${artifacts}/bomb-${index + 1}-after.png` });
    report.push({ price, beforeBuy, afterBuy: beforeBuy - price, afterExplosion: await score(), restoredQueue: heldQueue, uses: index + 1 });
    // The restored calf advances exactly as an ordinary throw.
    await dropMany(1);
    expect((await queue())[0]).toBe(heldQueue[1]);
  }
  await expect(button).toContainText("清除已用完"); await expect(button).toBeDisabled();
  expect(writes.slice(initialWrites)).toEqual([]); expect(errors).toEqual([]);
  await page.getByRole("button", { name: "暂停", exact: true }).click();
  await page.getByRole("button", { name: "重新开始", exact: true }).click();
  await expect(canvas).toHaveAttribute("data-bomb-uses", "0"); await expect(button).toHaveAttribute("data-state", "ready");
  await context.close();
  console.log(JSON.stringify({ report, errors, gameplayWrites: writes.slice(initialWrites), artifacts }, null, 2));
} finally { await browser.close(); }
