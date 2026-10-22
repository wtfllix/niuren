import { chromium, expect } from "@playwright/test";
import { mkdir } from "node:fs/promises";

const baseURL = process.env.SWING_UI_URL || "http://127.0.0.1:4188";
const artifacts = "/tmp/niuren-swing-preview";
await mkdir(artifacts, { recursive: true });
const browser = await chromium.launch({ headless: true });
const reports = [];
const expectedDurations = [6.52, 8.22, 2.81, 4.50, 7.13];

async function inspectAudio(page) {
  return page.evaluate(() => {
    const audio = window.__swingTestAudio;
    const samples = new Float32Array(2048);
    audio.analyser?.getFloatTimeDomainData(samples);
    return {
      state: audio.context?.state,
      duration: audio.source?.buffer?.duration,
      rate: audio.source?.playbackRate.value,
      rms: Math.sqrt(samples.reduce((sum, sample) => sum + sample * sample, 0) / samples.length),
    };
  });
}

try {
  for (const size of [
    { name: "desktop", width: 1440, height: 900 },
    { name: "mobile", width: 390, height: 844, touch: true },
    { name: "small-mobile", width: 320, height: 568, touch: true },
  ]) {
    const context = await browser.newContext({ viewport: size, isMobile: !!size.touch, hasTouch: !!size.touch, deviceScaleFactor: 1 });
    const page = await context.newPage();
    const errors = [];
    await page.addInitScript(() => {
      window.__swingTestAudio = { starts: [], decoded: [] };
      window.__swingCsp = [];
      document.addEventListener("securitypolicyviolation", (event) => window.__swingCsp.push(event.violatedDirective));
      const prototype = AudioContext.prototype;
      const createSource = prototype.createBufferSource;
      const createAnalyser = prototype.createAnalyser;
      const decodeAudioData = prototype.decodeAudioData;
      prototype.decodeAudioData = function (...args) {
        return decodeAudioData.apply(this, args).then((buffer) => {
          window.__swingTestAudio.decoded.push(buffer.duration);
          return buffer;
        });
      };
      prototype.createBufferSource = function () {
        const source = createSource.call(this);
        window.__swingTestAudio.source = source;
        window.__swingTestAudio.context = this;
        const start = source.start;
        source.start = function (...args) {
          window.__swingTestAudio.starts.push({ duration: this.buffer.duration, time: performance.now() });
          return start.apply(this, args);
        };
        return source;
      };
      prototype.createAnalyser = function () {
        const analyser = createAnalyser.call(this);
        window.__swingTestAudio.analyser = analyser;
        return analyser;
      };
    });
    page.on("pageerror", (error) => errors.push(error.message));
    await page.route("**/*", (route) => new URL(route.request().url()).origin === new URL(baseURL).origin ? route.continue() : route.abort());
    const response = await page.goto(`${baseURL}/games/swing`, { waitUntil: "networkidle" });
    expect(page.url()).toContain("/games/swing/index.html");
    expect(response.headers()["content-security-policy"]).toContain("default-src 'self'");
    await expect(page).toHaveTitle("欺负一头牛 · 三千牛棚");
    await expect(page.locator("h1")).toHaveText("欺负一头牛");
    await expect(page.locator(".disclaimer")).toHaveText("仅供娱乐");
    const background = await page.locator(".landscape img").evaluate((image) => ({ src: image.currentSrc, loaded: image.complete && image.naturalWidth > 0 }));
    expect(background.loaded).toBe(true);
    expect(background.src).toContain(size.touch ? "mobile-" : "desktop-");
    await page.screenshot({ path: `${artifacts}/${size.name}.png`, animations: "disabled" });
    await page.locator("#automatic").click();
    await expect(page.locator("#automatic")).toHaveAttribute("aria-pressed", "true");
    await expect.poll(() => page.evaluate(() => window.__swingTestAudio.decoded.length)).toBe(expectedDurations.length);
    const decoded = await page.evaluate(() => window.__swingTestAudio.decoded);
    for (const duration of expectedDurations) expect(decoded.some((actual) => Math.abs(actual - duration) < .1)).toBe(true);
    await expect.poll(async () => (await inspectAudio(page)).rms, { timeout: 10000 }).toBeGreaterThan(.001);
    const audio = await inspectAudio(page);
    expect(expectedDurations.some((duration) => Math.abs(duration - audio.duration) < .1)).toBe(true);
    expect(audio.rate).toBeGreaterThanOrEqual(.7);
    expect(audio.rate).toBeLessThanOrEqual(2);
    await expect(page.locator("#turns")).toHaveText("0");
    await expect.poll(async () => Number(await page.locator("#speed").textContent())).toBeGreaterThanOrEqual(1.2);
    const automaticSpeeds = [];
    await expect.poll(async () => {
      automaticSpeeds.push(Number(await page.locator("#speed").textContent()));
      return Math.max(...automaticSpeeds) - Math.min(...automaticSpeeds);
    }, { timeout: 12000 }).toBeGreaterThan(.4);
    expect(automaticSpeeds.every((speed) => speed >= 1.2 && speed <= 4.6)).toBe(true);
    console.log(`PASS automatic speed varies (${Math.min(...automaticSpeeds)}–${Math.max(...automaticSpeeds)} turns/s)`);
    await page.screenshot({ path: `${artifacts}/${size.name}-swinging.png`, animations: "disabled" });
    await expect(page.locator("#turns")).toHaveText("0");
    if (!size.touch) {
      await expect.poll(() => page.evaluate(() => window.__swingTestAudio.starts.length), { timeout: 16000 }).toBeGreaterThanOrEqual(2);
      const phrases = await page.evaluate(() => window.__swingTestAudio.starts.slice(0, 2));
      expect(phrases[0].duration).not.toBeCloseTo(phrases[1].duration, 1);
      // Variable playback can reach 2x; the next clip must still wait for completion.
      expect(phrases[1].time - phrases[0].time).toBeGreaterThan(phrases[0].duration / 2 * 1000 - 50);
      console.log("PASS real recordings finish and switch without repeating");
    }
    await page.locator("#voice").click();
    await expect(page.locator("#voiceMenu")).toBeVisible();
    await expect(page.locator("#voiceMenu button")).toHaveCount(expectedDurations.length + 1);
    await page.locator("#voiceMenu button", { hasText: "朝天门" }).click();
    await expect(page.locator("#voice")).toHaveText("朝天门");
    await expect(page.locator("#voiceMenu")).toBeHidden();
    await expect.poll(async () => (await inspectAudio(page)).duration).toBeGreaterThan(8.1);
    expect((await inspectAudio(page)).duration).toBeLessThan(8.4);
    expect(await page.evaluate(() => localStorage.getItem("niuren-swing-voice-v1"))).toBe("1");
    const pinnedStarts = await page.evaluate(() => window.__swingTestAudio.starts.length);
    await page.waitForTimeout(1200);
    expect(await page.evaluate(() => window.__swingTestAudio.starts.length)).toBe(pinnedStarts);
    await page.locator("#voice").click();
    await page.locator("#voiceMenu button", { hasText: "随机播放" }).click();
    await expect(page.locator("#voice")).toHaveText("随机");
    expect(await page.evaluate(() => localStorage.getItem("niuren-swing-voice-v1"))).toBe("-1");
    console.log("PASS fixed voice keeps one phrase and returns to random");
    await page.locator("#sound").click();
    await expect(page.locator("#sound")).toHaveAttribute("aria-pressed", "true");
    await expect.poll(async () => (await inspectAudio(page)).rms).toBeLessThan(.0001);
    await page.locator("#sound").click();
    await expect.poll(async () => (await inspectAudio(page)).rms).toBeGreaterThan(.001);
    await page.locator("#pause").click();
    await expect.poll(async () => (await inspectAudio(page)).state).toBe("suspended");
    await page.locator("#pause").click();
    await expect.poll(async () => (await inspectAudio(page)).rms).toBeGreaterThan(.001);
    await page.locator("#automatic").click();
    await page.waitForTimeout(700);
    await expect(page.locator("#turns")).toHaveText("0");
    if (!size.touch) {
      const cx = size.width / 2;
      const cy = size.height * .4;
      await page.mouse.move(cx + 70, cy);
      await page.mouse.down();
      for (let i = 0; i < 150; i++) {
        const angle = i / 28 * Math.PI * 2;
        await page.mouse.move(cx + 70 * Math.cos(angle), cy + 70 * Math.sin(angle));
        await page.waitForTimeout(16);
      }
      await page.mouse.up();
      await page.locator("#pause").click();
      const count = Number((await page.locator("#turns").innerText()).replaceAll(",", ""));
      expect(count).toBeGreaterThan(0);
      await page.reload({ waitUntil: "networkidle" });
      await expect(page.locator("#turns")).toHaveText(count.toLocaleString("zh-CN"));
    } else {
      // Exercise missing sensor events independently of browser permission UI.
      await page.evaluate(() => Object.defineProperty(DeviceMotionEvent, "requestPermission", { configurable: true, value: () => Promise.resolve("granted") }));
      await page.locator("#motion").click();
      await expect(page.locator("#status")).toContainText("未收到体感信号", { timeout: 6000 });
      await page.evaluate(() => Object.defineProperty(DeviceMotionEvent, "requestPermission", { configurable: true, value: () => Promise.resolve("denied") }));
      await page.locator("#motion").click();
      await expect(page.locator("#status")).toContainText("未开启体感权限");
    }
    const layout = await page.evaluate(() => ({ width: innerWidth, scrollWidth: document.documentElement.scrollWidth, buttons: Array.from(document.querySelectorAll(".buttons button:not([hidden])")).map((button) => { const box = button.getBoundingClientRect(); return { left: box.left, right: box.right, top: box.top, bottom: box.bottom }; }), violations: window.__swingCsp }));
    expect(layout.scrollWidth).toBeLessThanOrEqual(size.width);
    expect(layout.buttons.every((button) => button.left >= 0 && button.right <= size.width && button.bottom <= size.height)).toBe(true);
    expect(layout.violations).toEqual([]);
    expect(errors).toEqual([]);
    reports.push({ name: size.name, background, audio, layout });
    await context.close();
    console.log(`PASS ${size.name}`);
  }
  // Denied storage must leave the game usable, and failed decoding must be visible.
  const page = await browser.newPage();
  await page.addInitScript(() => {
    Storage.prototype.getItem = Storage.prototype.setItem = () => { throw new Error("Storage denied"); };
    AudioContext.prototype.decodeAudioData = () => Promise.reject(new Error("Unsupported audio"));
  });
  await page.goto(`${baseURL}/games/swing`);
  await page.locator("#automatic").click();
  await expect(page.locator("#status")).toContainText("无法播放录音");
  await expect(page.locator("#speed")).not.toHaveText("0.0");
  console.log("PASS storage denied / audio decoding failure message");
  console.log(JSON.stringify({ artifacts, reports }, null, 2));
} finally { await browser.close(); }
