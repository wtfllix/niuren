/**
 * 首页时间轴滚动性能采样（诊断用，不替代生产发布验证）。
 *
 * 前提：诊断用生产模式构建（ALLOW_MISSING_AUDIO_FILES=true next build --webpack）
 * 与 next start 已在 PERF_URL 上运行；该构建跳过内容门禁，只用于性能诊断。
 *
 * 参数（环境变量）：
 *   PERF_URL   默认 http://127.0.0.1:3210
 *   PERF_ENVS       desktop,mobile（默认两者）
 *   PERF_REPS       每组重复次数（默认 3）
 *   PERF_GROUPS     baseline,a,b,c,d,all（默认全部）
 *   PERF_SCROLL_MS  滚动采样时长（默认 5000）
 */
import { chromium } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";

const base = process.env.PERF_URL || "http://127.0.0.1:3210";
const envKeys = (process.env.PERF_ENVS || "desktop,mobile").split(",");
const reps = Number(process.env.PERF_REPS || 3);
const groupKeys = (process.env.PERF_GROUPS || "baseline,a,b,c,d,all").split(",");
const scrollMs = Number(process.env.PERF_SCROLL_MS || 5000);
const outDir = "artifacts/brand-perf";
await mkdir(outDir, { recursive: true });

const ENVS = {
  desktop: { viewport: { width: 1440, height: 900 }, isMobile: false, hasTouch: false, throttle: 1, dpr: 1 },
  "desktop-hi": { viewport: { width: 1440, height: 900 }, isMobile: false, hasTouch: false, throttle: 4, dpr: 2 },
  mobile: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, throttle: 4, dpr: 3 },
  "mobile-low": { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, throttle: 10, dpr: 3 },
  "mobile-ultra": { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, throttle: 20, dpr: 3 },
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
  materials: `[data-niu-home] .timeline-stage{background:#f8efdd !important;background-image:none !important;box-shadow:none !important;}
      [data-niu-home] .timeline-stage::before{background-image:none !important;}
      [data-niu-home] .timeline-stage .timeline-node .polaroid{box-shadow:none !important;background:#fffdf8 !important;border-color:transparent !important;}
      [data-niu-home] .timeline-stage .pin{box-shadow:none !important;background:#ec655d !important;border-color:transparent !important;}`,
  e: `[data-niu-home] .moment-replay-image{animation:none !important;}
      [data-niu-home] .moment-danmaku-item{animation:none !important;will-change:auto !important;}`,
};

const INIT_INSTRUMENT = () => {
  window.__perfCounts = { raf: 0, totalLength: 0, pointAtLength: 0, screenCtm: 0, rectReads: 0, mediaPlay: 0 };
  const counts = () => window.__perfCounts;
  const raf = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (cb) => { counts().raf += 1; return raf(cb); };
  const pathProto = SVGPathElement.prototype;
  const totalLength = pathProto.getTotalLength;
  pathProto.getTotalLength = function () { counts().totalLength += 1; return totalLength.call(this); };
  const pointAtLength = pathProto.getPointAtLength;
  pathProto.getPointAtLength = function (distance) { counts().pointAtLength += 1; return pointAtLength.call(this, distance); };
  const ctmHost = (typeof SVGGraphicsElement !== "undefined" ? SVGGraphicsElement.prototype : SVGElement.prototype);
  const screenCtm = ctmHost.getScreenCTM;
  ctmHost.getScreenCTM = function () { counts().screenCtm += 1; return screenCtm.call(this); };
  const rect = Element.prototype.getBoundingClientRect;
  Element.prototype.getBoundingClientRect = function () { counts().rectReads += 1; return rect.call(this); };
  const play = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function () { counts().mediaPlay += 1; return play.call(this); };
};

const FIXTURES = [
  ["**/api/v1/visitors", { enabled: true, count: 1234 }],
  ["**/api/account", { enabled: true, user: null }],
  ["**/api/v1/comments", { enabled: true, comments: [] }],
  ["**/api/community/status", { enabled: true }],
  ["**/api/announcements/current", { announcement: null }],
  ["**/api/account/check-in", { ok: true, checkin: { checkedInToday: false, totalDays: 7, lastCheckinDate: null } }],
];

async function prepare(page, env, group) {
  await page.addInitScript(INIT_INSTRUMENT);
  if (group === "d" || process.env.PERF_HOLD_DRAW === "1") {
    // 关闭时间轴滚动路径动画：draw() 依赖 getScreenCTM，返回 null 后直接早退。
    await page.addInitScript(() => {
      const host = (typeof SVGGraphicsElement !== "undefined" ? SVGGraphicsElement.prototype : SVGElement.prototype);
      host.getScreenCTM = () => null;
    });
  }
  await page.addInitScript(() => sessionStorage.setItem("niuren-home-login-prompt-dismissed", "1"));
  for (const [path, json] of FIXTURES) await page.route(path, (route) => route.fulfill({ json }));
  // 隔离外部视频线路，避免网络抖动干扰滚动测量（轮播另做专项）。
  await page.route("**://audio-axis-*.niu123.net/**", (route) => route.abort());
  await page.route("**/*.mp4", (route) => route.abort());
}

async function runScroll(page, group, env) {
  const cdp = await page.context().newCDPSession(page);
  if (env && env.throttle > 1) await cdp.send("Emulation.setCPUThrottlingRate", { rate: env.throttle });
  await cdp.send("Performance.enable");
  const layerIds = new Set();
  cdp.on("LayerTree.layerTreeDidChange", (event) => { for (const layer of event.layers || []) layerIds.add(layer.layerId); });
  await cdp.send("LayerTree.enable");
  const metricsBefore = (await cdp.send("Performance.getMetrics")).metrics;

  const result = await page.evaluate(async ({ duration }) => {
    const stage = document.querySelector(".timeline-stage");
    const start = Math.max(0, window.scrollY + (stage ? stage.getBoundingClientRect().top : 0) - 120);
    window.scrollTo({ top: start, behavior: "instant" });
    await new Promise((resolve) => setTimeout(resolve, 900));
    const end = Math.max(start + 1, document.documentElement.scrollHeight - window.innerHeight);
    const frames = [];
    const longTasks = [];
    let longTaskTotal = 0;
    let mutations = 0;
    let scrollEvents = 0;
    const observer = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) { longTasks.push(entry.duration); longTaskTotal += entry.duration; }
    });
    try { observer.observe({ type: "longtask", buffered: false }); } catch {}
    const mo = new MutationObserver((records) => { mutations += records.length; });
    mo.observe(document.getElementById("main-content") || document.body, { subtree: true, childList: true, attributes: true, characterData: true });
    const onScroll = () => { scrollEvents += 1; };
    window.addEventListener("scroll", onScroll, { passive: true });
    let last = performance.now();
    const startedAt = last;
    await new Promise((resolve) => {
      function step(now) {
        frames.push(now - last);
        last = now;
        const progress = Math.min(1, (now - startedAt) / duration);
        window.scrollTo({ top: Math.round(start + (end - start) * progress), behavior: "instant" });
        if (progress < 1) requestAnimationFrame(step);
        else setTimeout(resolve, 250);
      }
      requestAnimationFrame(step);
    });
    window.removeEventListener("scroll", onScroll);
    observer.disconnect();
    mo.disconnect();
    const total = frames.reduce((sum, value) => sum + value, 0);
    const sorted = frames.slice().sort((a, b) => a - b);
    const q = (p) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor(sorted.length * p)))] || 0;
    return {
      frames: frames.length,
      measuredMs: +total.toFixed(1),
      avgFps: +(frames.length / (total / 1000)).toFixed(1),
      p50: +q(0.5).toFixed(1),
      p95: +q(0.95).toFixed(1),
      p99: +q(0.99).toFixed(1),
      maxFrame: +Math.max(...frames).toFixed(1),
      over50ms: frames.filter((value) => value > 50).length,
      over100ms: frames.filter((value) => value > 100).length,
      longTasks: longTasks.length,
      longTaskMs: +longTaskTotal.toFixed(1),
      mutations,
      scrollEvents,
      counts: window.__perfCounts,
      scrollRange: { start: Math.round(start), end: Math.round(end) },
      scrollHeight: document.documentElement.scrollHeight,
    };
  }, { duration: scrollMs });

  const metricsAfter = (await cdp.send("Performance.getMetrics")).metrics;
  const pick = (metrics, name) => (metrics.find((metric) => metric.name === name) || {}).value ?? 0;
  result.mainThread = {
    taskMs: +((pick(metricsAfter, "TaskDuration") - pick(metricsBefore, "TaskDuration")) * 1000).toFixed(1),
    scriptMs: +((pick(metricsAfter, "ScriptDuration") - pick(metricsBefore, "ScriptDuration")) * 1000).toFixed(1),
    layoutMs: +((pick(metricsAfter, "LayoutDuration") - pick(metricsBefore, "LayoutDuration")) * 1000).toFixed(1),
    styleMs: +((pick(metricsAfter, "RecalcStyleDuration") - pick(metricsBefore, "RecalcStyleDuration")) * 1000).toFixed(1),
    layoutCount: Math.round(pick(metricsAfter, "LayoutCount") - pick(metricsBefore, "LayoutCount")),
    styleCount: Math.round(pick(metricsAfter, "RecalcStyleCount") - pick(metricsBefore, "RecalcStyleCount")),
    heapMB: +(pick(metricsAfter, "JSHeapUsedSize") / 1048576).toFixed(1),
    nodes: Math.round(pick(metricsAfter, "Nodes")),
  };
  result.layers = layerIds.size;
  await cdp.send("LayerTree.disable").catch(() => {});
  if (env && env.throttle > 1) await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 }).catch(() => {});
  await cdp.detach();
  result.resources = await page.evaluate(() => {
    const entries = performance.getEntriesByType("resource");
    const images = entries.filter((entry) => entry.initiatorType === "img");
    return {
      imageCount: images.length,
      imageBytes: images.reduce((sum, entry) => sum + (entry.transferSize || 0), 0),
      decodedImageBytes: images.reduce((sum, entry) => sum + (entry.decodedBodySize || 0), 0),
      domImages: document.images.length,
      totalResources: entries.length,
    };
  });
  return result;
}

const GPU_ARGS = process.env.PERF_GPU === "1"
  ? ["--enable-gpu", "--ignore-gpu-blocklist", "--use-gl=angle", "--use-angle=gl"]
  : [];
const browser = await chromium.launch({ headless: true, args: GPU_ARGS });
const summary = { url: base, scrollMs, reps, envs: {} };

for (const envKey of envKeys) {
  const env = ENVS[envKey];
  summary.envs[envKey] = {};
  for (const group of groupKeys) {
    const runs = [];
    for (let rep = 0; rep < reps; rep += 1) {
      const context = await browser.newContext({ viewport: env.viewport, isMobile: env.isMobile, hasTouch: env.hasTouch, deviceScaleFactor: env.dpr || 1 });
      const page = await context.newPage();
      const errors = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await prepare(page, env, group);
      await page.goto(`${base}/`, { waitUntil: "domcontentloaded", timeout: 120_000 });
      await page.waitForTimeout(Number(process.env.PERF_WARMUP || 2500));
      if (CSS[group]) await page.addStyleTag({ content: CSS[group] });
      await page.waitForTimeout(300);
      const result = await runScroll(page, group, env);
      result.errors = errors;
      runs.push(result);
      await context.close();
      process.stdout.write(`  ${envKey}/${group} rep${rep + 1}: ${result.avgFps} fps, p95 ${result.p95}ms, long ${result.longTasks}\n`);
    }
    const median = (key) => {
      const values = runs.map((run) => run[key]).filter((value) => typeof value === "number").sort((a, b) => a - b);
      return values.length ? +values[Math.floor(values.length / 2)].toFixed(1) : null;
    };
    const pickRuns = (selector) => runs.map(selector);
    summary.envs[envKey][group] = {
      avgFps: median("avgFps"),
      p50: median("p50"),
      p95: median("p95"),
      p99: median("p99"),
      maxFrame: median("maxFrame"),
      over50ms: median("over50ms"),
      over100ms: median("over100ms"),
      longTasks: median("longTasks"),
      longTaskMs: median("longTaskMs"),
      taskMs: (() => { const v = pickRuns((run) => run.mainThread.taskMs).sort((a, b) => a - b); return v[Math.floor(v.length / 2)]; })(),
      scriptMs: (() => { const v = pickRuns((run) => run.mainThread.scriptMs).sort((a, b) => a - b); return v[Math.floor(v.length / 2)]; })(),
      layoutMs: (() => { const v = pickRuns((run) => run.mainThread.layoutMs).sort((a, b) => a - b); return v[Math.floor(v.length / 2)]; })(),
      styleMs: (() => { const v = pickRuns((run) => run.mainThread.styleMs).sort((a, b) => a - b); return v[Math.floor(v.length / 2)]; })(),
      layoutCount: median("layoutCount"),
      styleCount: median("styleCount"),
      layers: median("layers"),
      mutations: median("mutations"),
      scrollEvents: median("scrollEvents"),
      geometry: {
        totalLength: (() => { const v = pickRuns((run) => run.counts.totalLength).sort((a, b) => a - b); return v[Math.floor(v.length / 2)]; })(),
        pointAtLength: (() => { const v = pickRuns((run) => run.counts.pointAtLength).sort((a, b) => a - b); return v[Math.floor(v.length / 2)]; })(),
        screenCtm: (() => { const v = pickRuns((run) => run.counts.screenCtm).sort((a, b) => a - b); return v[Math.floor(v.length / 2)]; })(),
        rectReads: (() => { const v = pickRuns((run) => run.counts.rectReads).sort((a, b) => a - b); return v[Math.floor(v.length / 2)]; })(),
      },
      images: runs[0].resources,
      heapMB: (() => { const v = pickRuns((run) => run.mainThread.heapMB).sort((a, b) => a - b); return v[Math.floor(v.length / 2)]; })(),
      errors: runs.flatMap((run) => run.errors).slice(0, 3),
      raw: runs,
    };
  }
}

await writeFile(`${outDir}/summary.json`, JSON.stringify(summary, null, 2));
await browser.close();
console.log(JSON.stringify(Object.fromEntries(Object.entries(summary.envs).map(([env, groups]) => [env, Object.fromEntries(Object.entries(groups).map(([group, value]) => [group, {
  fps: value.avgFps, p50: value.p50, p95: value.p95, p99: value.p99, long: value.longTasks, taskMs: value.taskMs, scriptMs: value.scriptMs, layoutMs: value.layoutMs, styleMs: value.styleMs, layers: value.layers, mutations: value.mutations,
}]))])), null, 2));
