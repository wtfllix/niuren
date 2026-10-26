import { chromium, expect } from "@playwright/test";
import { createServer } from "node:http";
import { readFile, mkdtemp, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import ts from "typescript";

const output = await mkdtemp(join(tmpdir(), "niuren-calf-combo-sound-"));
const root = resolve("public");
const modules = await Promise.all(["combo", "sound"].map(async name => ts.transpileModule(
  await readFile(`lib/merge-calf/browser/${name}.ts`, "utf8"),
  { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 } },
).outputText));
const html = `<!doctype html><meta charset="utf-8"><title>Combo audio browser check</title>
<button id="start">Start audio</button><script type="module">
const decoded = new WeakMap(), inputs = new WeakMap();
window.audioReport = { loaded: [], starts: [], stops: [], closed: 0 };
const fetchOriginal = window.fetch.bind(window);
window.fetch = async (...args) => {
  const response = await fetchOriginal(...args), bytes = response.arrayBuffer.bind(response);
  response.arrayBuffer = async () => { const data = await bytes(); inputs.set(data, String(args[0])); return data; };
  return response;
};
const NativeContext = window.AudioContext;
window.AudioContext = class extends NativeContext {
  async decodeAudioData(data) {
    const name = inputs.get(data), buffer = await super.decodeAudioData(data);
    decoded.set(buffer, name); window.audioReport.loaded.push({ name, duration: buffer.duration }); return buffer;
  }
  createBufferSource() {
    const source = super.createBufferSource(), start = source.start.bind(source), stop = source.stop.bind(source);
    source.start = (when = 0) => { window.audioReport.starts.push({ name: decoded.get(source.buffer), when, now: this.currentTime }); return start(when); };
    source.stop = (when = 0) => { window.audioReport.stops.push({ name: decoded.get(source.buffer), when }); return stop(when); };
    return source;
  }
  close() { window.audioReport.closed++; return super.close(); }
};
const { ComboCounter, GameSound } = await import('/check.mjs');
window.counter = new ComboCounter(); window.sound = new GameSound();
document.querySelector('#start').onclick = () => window.sound.start();
window.merge = (count, frame) => { for (let i = 0; i < count; i++) window.sound.combo(window.counter.merge(frame)); };
</script>`;
const server = createServer(async (request, response) => {
  try {
    const path = new URL(request.url, "http://localhost").pathname;
    if (path === "/") { response.setHeader("Content-Type", "text/html; charset=utf-8"); response.end(html); }
    else if (path === "/check.mjs") { response.setHeader("Content-Type", "text/javascript"); response.end(modules.join("\n")); }
    else if (path.startsWith("/games/merge-calf/audio/") && path.endsWith(".mp3") && resolve(root, "." + path).startsWith(root + "/")) {
      response.setHeader("Content-Type", "audio/mpeg"); response.end(await readFile(resolve(root, "." + path)));
    } else { response.statusCode = 404; response.end(); }
  } catch { response.statusCode = 404; response.end(); }
});
let browser;
try {
  await new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  const errors = []; page.on("pageerror", error => errors.push(error.message));
  await page.goto(`http://127.0.0.1:${server.address().port}`);
  await page.waitForFunction(() => typeof window.merge === "function");
  expect(await page.evaluate(() => window.audioReport.loaded)).toEqual([]);
  await page.getByRole("button", { name: "Start audio" }).click();
  await page.waitForFunction(() => window.audioReport.loaded.length === 7);
  const loaded = await page.evaluate(() => window.audioReport.loaded);
  for (const clip of ["good", "amazing", "excellent", "unbelievable"]) {
    const buffer = loaded.find(item => item.name.endsWith(`/combo-v1/${clip}.mp3`));
    expect(buffer.duration).toBeGreaterThan(.3); expect(buffer.duration).toBeLessThan(3);
  }
  const spoken = () => page.evaluate(() => window.audioReport.starts.filter(item => item.name.includes("/combo-v1/")));
  await page.evaluate(() => window.merge(8, 0));
  await expect.poll(async () => (await spoken()).map(item => item.name.split("/").at(-1))).toEqual(["unbelievable.mp3"]);
  await page.evaluate(() => { window.sound.pause(); window.sound.start(); window.merge(2, 100); });
  await expect.poll(async () => (await spoken()).at(-1).name).toContain("good.mp3");
  await page.evaluate(() => window.merge(2, 110));
  await expect.poll(async () => (await spoken()).at(-1).name).toContain("amazing.mp3");
  const transition = await page.evaluate(() => ({
    start: window.audioReport.starts.filter(item => item.name.endsWith("/combo-v1/amazing.mp3")).at(-1),
    stop: window.audioReport.stops.filter(item => item.name.endsWith("/combo-v1/good.mp3")).at(-1),
  }));
  expect(transition.start.when).toBeGreaterThanOrEqual(transition.stop.when);
  await page.evaluate(() => window.merge(2, 120));
  await expect.poll(async () => (await spoken()).at(-1).name).toContain("excellent.mp3");
  const count = (await spoken()).length;
  await page.evaluate(() => { window.sound.pause(); window.sound.start(); window.merge(2, 300); window.sound.pause(); });
  await page.waitForTimeout(250); expect(await spoken()).toHaveLength(count);
  await page.evaluate(() => { window.sound.start(); window.merge(2, 400); window.sound.setEnabled(false); });
  await page.waitForTimeout(250); expect(await spoken()).toHaveLength(count);
  await page.evaluate(() => window.sound.dispose());
  expect(await page.evaluate(() => window.audioReport.closed)).toBe(1);
  expect(errors).toEqual([]);
  const report = await page.evaluate(() => window.audioReport);
  await writeFile(join(output, "report.json"), JSON.stringify(report, null, 2));
  console.log("PASS: actual Chromium MP3 decoding, 2/4/6/8 callouts, burst coalescing, non-overlapping priority, pause/mute/dispose. Report: " + output);
} finally {
  await browser?.close(); await new Promise(resolve => server.close(resolve));
}
