/**
 * 用 Chrome Tracing 量化滚动期间的 Paint / Raster / Composite / Layout / Style 成本。
 * 与 perf-home-timeline.mjs 使用相同的诊断生产构建与滚动路径。
 *   PERF_GROUPS=baseline,a,b,d PERF_ENVS=mobile PERF_REPS=2 node scripts/perf-home-traces.mjs
 */
import { chromium } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";

const base = process.env.PERF_URL || "http://127.0.0.1:3210";
const envKeys = (process.env.PERF_ENVS || "desktop,mobile").split(",");
const reps = Number(process.env.PERF_REPS || 2);
const groupKeys = (process.env.PERF_GROUPS || "baseline,a,b,c,d,all").split(",");
const scrollMs = Number(process.env.PERF_SCROLL_MS || 2500);
const outDir = "artifacts/brand-perf";
await mkdir(outDir, { recursive: true });

const ENVS = {
  desktop: { viewport: { width: 1440, height: 900 }, isMobile: false, hasTouch: false, throttle: 1, dpr: 1 },
  mobile: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, throttle: 4, dpr: 3 },
  "mobile-low": { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, throttle: 10, dpr: 3 },
};

const CSS = {
  a: `[data-niu-home] .timeline-stage{background:#f8efdd !important;background-image:none !important;box-shadow:none !important;}
      [data-niu-home] .timeline-stage::before{background-image:none !important;}`,
  b: `[data-niu-home] .timeline-stage .timeline-node .polaroid{box-shadow:none !important;background:#fffdf8 !important;border-color:transparent !important;}
      [data-niu-home] .timeline-stage .timeline-node .polaroid:hover{box-shadow:none !important;}
      [data-niu-home] .timeline-stage .pin{box-shadow:none !important;background:#ec655d !important;border-color:transparent !important;}`,
  c: `[data-niu-home] .polaroid-photo{filter:none !important;}
      [data-niu-home] .moment-replay-image{filter:none !important;}
      .site-header{backdrop-filter:none !important;}
      [data-niu-home] .moment-video-play{backdrop-filter:none !important;}`,
  d: `[data-niu-home] .timeline-node,[data-niu-home] .polaroid{transition:none !important;}
      [data-niu-home] .timeline-traveler{will-change:auto !important;}`,
};

const FIXTURES = [
  ["**/api/v1/visitors", { enabled: true, count: 1234 }],
  ["**/api/account", { enabled: true, user: null }],
  ["**/api/v1/comments", { enabled: true, comments: [] }],
  ["**/api/community/status", { enabled: true }],
  ["**/api/announcements/current", { announcement: null }],
  ["**/api/account/check-in", { ok: true, checkin: { checkedInToday: false, totalDays: 7, lastCheckinDate: null } }],
];

const browser = await chromium.launch({ headless: true });
const summary = { url: base, scrollMs, envs: {} };

for (const envKey of envKeys) {
  const env = ENVS[envKey];
  summary.envs[envKey] = {};
  for (const group of groupKeys) {
    const runs = [];
    for (let rep = 0; rep < reps; rep += 1) {
      const context = await browser.newContext({ viewport: env.viewport, isMobile: env.isMobile, hasTouch: env.hasTouch, deviceScaleFactor: env.dpr });
      const page = await context.newPage();
      await page.addInitScript(() => sessionStorage.setItem("niuren-home-login-prompt-dismissed", "1"));
      for (const [path, json] of FIXTURES) await page.route(path, (route) => route.fulfill({ json }));
      await page.route("**://audio-axis-*.niu123.net/**", (route) => route.abort());
      await page.route("**/*.mp4", (route) => route.abort());
      if (group === "d") {
        await page.addInitScript(() => {
          const host = (typeof SVGGraphicsElement !== "undefined" ? SVGGraphicsElement.prototype : SVGElement.prototype);
          host.getScreenCTM = () => null;
        });
      }
      const cdp = await context.newCDPSession(page);
      if (env.throttle > 1) await cdp.send("Emulation.setCPUThrottlingRate", { rate: env.throttle });
      await page.goto(`${base}/`, { waitUntil: "domcontentloaded", timeout: 120_000 });
      await page.waitForTimeout(1200);
      if (CSS[group]) await page.addStyleTag({ content: CSS[group] });
      await page.evaluate(() => {
        const stage = document.querySelector(".timeline-stage");
        window.scrollTo({ top: Math.max(0, window.scrollY + stage.getBoundingClientRect().top - 120), behavior: "instant" });
      });
      await page.waitForTimeout(900);

      const events = [];
      cdp.on("Tracing.dataCollected", (payload) => { for (const event of payload.value) events.push(event); });
      const tracingDone = new Promise((resolve) => cdp.once("Tracing.tracingComplete", resolve));
      await cdp.send("Tracing.start", {
        categories: "devtools.timeline,disabled-by-default-devtools.timeline,disabled-by-default-devtools.timeline.frame,blink.user_timing,benchmark",
        transferMode: "ReportEvents",
      });
      await page.evaluate(async (duration) => {
        const start = window.scrollY;
        const end = document.documentElement.scrollHeight - window.innerHeight;
        const startedAt = performance.now();
        await new Promise((resolve) => {
          function step(now) {
            const progress = Math.min(1, (now - startedAt) / duration);
            window.scrollTo({ top: Math.round(start + (end - start) * progress), behavior: "instant" });
            if (progress < 1) requestAnimationFrame(step); else resolve();
          }
          requestAnimationFrame(step);
        });
      }, scrollMs);
      await page.waitForTimeout(150);
      await cdp.send("Tracing.end");
      await tracingDone.catch(() => {});
      await cdp.detach();

      const totals = {};
      const counts = {};
      const longTasks = [];
      let firstTs = Infinity;
      let lastTs = 0;
      for (const event of events) {
        if (typeof event.ts === "number") {
          if (event.ts < firstTs) firstTs = event.ts;
          if (event.ts > lastTs) lastTs = event.ts;
        }
        if (event.ph !== "X" || typeof event.dur !== "number") continue;
        const name = event.name;
        totals[name] = (totals[name] || 0) + event.dur / 1000;
        counts[name] = (counts[name] || 0) + 1;
        if ((name === "RasterTask" || name === "Paint") && event.dur / 1000 > 16) longTasks.push({ name, ms: +(event.dur / 1000).toFixed(1) });
      }
      const pick = (name) => ({ ms: +(totals[name] || 0).toFixed(1), count: counts[name] || 0 });
      runs.push({
        paint: pick("Paint"),
        raster: pick("RasterTask"),
        composite: pick("CompositeLayers"),
        updateLayerTree: pick("UpdateLayerTree"),
        layout: pick("Layout"),
        style: pick("UpdateLayoutTree"),
        beginFrame: pick("BeginFrame"),
        drawFrame: pick("DrawFrame"),
        longPaintRaster: longTasks.length,
        longestPaintRaster: longTasks.sort((a, b) => b.ms - a.ms).slice(0, 3),
        traceMs: +((lastTs - firstTs) / 1000).toFixed(0),
      });
      await context.close();
      process.stdout.write(`  ${envKey}/${group} rep${rep + 1}: paint ${runs[runs.length - 1].paint.ms}ms, raster ${runs[runs.length - 1].raster.ms}ms, composite ${runs[runs.length - 1].composite.ms}ms\n`);
    }
    const median = (selector) => {
      const values = runs.map(selector).filter((value) => typeof value === "number").sort((a, b) => a - b);
      return values.length ? +values[Math.floor(values.length / 2)].toFixed(1) : 0;
    };
    summary.envs[envKey][group] = {
      paintMs: median((run) => run.paint.ms), paintCount: median((run) => run.paint.count),
      rasterMs: median((run) => run.raster.ms), rasterCount: median((run) => run.raster.count),
      compositeMs: median((run) => run.composite.ms), compositeCount: median((run) => run.composite.count),
      layerTreeMs: median((run) => run.updateLayerTree.ms),
      layoutMs: median((run) => run.layout.ms), styleMs: median((run) => run.style.ms),
      beginFrames: median((run) => run.beginFrame.count), drawFrames: median((run) => run.drawFrame.count),
      longPaintRaster: median((run) => run.longPaintRaster),
      longest: runs.map((run) => run.longestPaintRaster).flat().sort((a, b) => b.ms - a.ms).slice(0, 3),
      raw: runs,
    };
  }
}

await writeFile(`${outDir}/traces-summary.json`, JSON.stringify(summary, null, 2));
await browser.close();
console.log(JSON.stringify(Object.fromEntries(Object.entries(summary.envs).map(([env, groups]) => [env, Object.fromEntries(Object.entries(groups).map(([group, value]) => [group, {
  paint: value.paintMs, raster: value.rasterMs, composite: value.compositeMs, layout: value.layoutMs, style: value.styleMs, frames: value.drawFrames, longPaintRaster: value.longPaintRaster,
}]))])), null, 2));
