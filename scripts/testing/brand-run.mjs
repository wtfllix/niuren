import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import { mkdir, writeFile, appendFile } from "node:fs/promises";
import { chromium, expect } from "@playwright/test";
import { checkHttp, targetURL, launchBrowser } from "./preflight.mjs";

export function selection(fullWidths, allRoutes, env = process.env) {
  const quick = env.QUICK === "1";
  const selected = (raw, fallback, allowed, name) => {
    const values = raw ? raw.split(",").map(s => s.trim()) : fallback;
    assert(values.length && values.every(v => allowed.includes(v)), `Invalid ${name}; allowed: ${allowed.join(",")}`);
    assert.equal(new Set(values).size, values.length, `Duplicate ${name}`);
    return values;
  };
  const widths = selected(env.WIDTHS, quick ? ["390", "1440"] : fullWidths.map(String), fullWidths.map(String), "WIDTHS").map(Number);
  const names = selected(env.ROUTES, quick ? ["home", "danmu", "ranking"] : allRoutes.map(r => r.name), allRoutes.map(r => r.name), "ROUTES");
  const allowedChecks = ["layout", "interaction", "account", "reduced", "isolation"];
  const checks = selected(env.CHECKS, quick ? ["layout", "interaction"] : allowedChecks, allowedChecks, "CHECKS");
  return { quick, widths, routes: names.map(name => allRoutes.find(r => r.name === name)), checks,
    scope: env.ROUTES || env.WIDTHS || env.CHECKS ? "targeted" : quick ? "smoke" : "full" };
}

export function createRun(suite, plan, env = process.env) {
  // Include module loading/process startup in the process wall clock.
  const started = performance.now() - process.uptime() * 1000;
  const metrics = { suite, startedAt: new Date().toISOString(), mode: plan.quick ? "QUICK" : "FULL", scope: plan.scope, preflightMs: 0,
    serviceReuseMs: 0, serviceStartMs: 0, service: "existing", browserStartMs: 0, pageMs: 0,
    screenshotMs: 0, cleanupMs: 0, failures: 0, retries: 0, screenshots: 0, units: [] };
  const measure = async (key, fn) => { const t = performance.now(); try { return await fn(); } finally { metrics[key] += performance.now() - t; } };
  const base = env.HOME_REVIEW_URL || "http://127.0.0.1:3100";
  const output = `artifacts/${suite}`;
  let browser;
  return {
    metrics, base, output,
    async start() {
     try {
      await measure("preflightMs", async () => { targetURL(base); });
      await measure("serviceReuseMs", () => checkHttp({ baseURL: base, timeoutMs: 15000,
        validate: html => html.includes('data-niu-brand="v1"') && html.includes('class="site-header"') }));
      browser = await measure("browserStartMs", () => launchBrowser(chromium));
      return browser;
     } catch (error) {
       metrics.failures++;
       console.error(JSON.stringify({suite,mode:metrics.mode,stage:"preflight/service/browser",error:error.message}));
       throw error;
     }
    },
    cleanup(fn) { return measure("cleanupMs", fn); },
    async shot(page, path, options = {}) {
      if (plan.quick) return;
      await mkdir(path.slice(0, path.lastIndexOf("/")), { recursive: true });
      await measure("screenshotMs", () => page.screenshot({ path, animations: "disabled", ...options }));
      metrics.screenshots++;
    },
    async unit(label, page, fn) {
      const t = performance.now(), previousShots = metrics.screenshotMs;
      try { await fn(); }
      catch (error) {
        metrics.failures++;
        const pathname = page && page.url().startsWith("http") ? new URL(page.url()).pathname : null;
        console.error(JSON.stringify({ suite, mode: metrics.mode, unit: label, page: pathname,
          viewport: page?.viewportSize(), error: error.message }));
        if (env.DIAGNOSTIC_SCREENSHOTS === "1" && page && !page.isClosed()) {
          await mkdir(`${output}/failures`, { recursive: true });
          await measure("screenshotMs", () => page.screenshot({ path: `${output}/failures/${label}.png`, animations: "disabled", timeout: 3000 })).catch(e => console.error(`Diagnostic screenshot failed: ${e.name}`));
        }
        throw error;
      } finally {
        const ms = performance.now() - t - (metrics.screenshotMs - previousShots);
        metrics.pageMs += ms;
        metrics.units.push({ label, ms: Math.round(ms) });
      }
    },
    async finish() {
      if (browser) await measure("cleanupMs", () => browser.close());
      metrics.totalMs = Math.round(performance.now() - started);
      for (const key of Object.keys(metrics)) if (typeof metrics[key] === "number") metrics[key] = Math.round(metrics[key]);
      await mkdir(output, { recursive: true });
      await writeFile(`${output}/${plan.quick ? "quick" : plan.scope === "full" ? "full" : "targeted"}-timing.json`, JSON.stringify(metrics, null, 2));
      await appendFile(`${output}/runs.jsonl`, JSON.stringify(metrics) + "\n");
      console.log(JSON.stringify({ timing: metrics }));
    },
  };
}

export function trackPage(page, results, label) {
  const errors = [], hydration = [];
  page.on("pageerror", e => { errors.push(e.message); results.errors.push(`[${label}] ${e.message}`); });
  page.on("console", message => {
    if (message.type() === "error" && /hydration|hydrated but|didn't match/i.test(message.text())) {
      hydration.push(message.text()); results.hydration.push(`[${label}] ${message.text()}`);
    }
  });
  return () => { expect(errors, `${label}: page errors`).toEqual([]); expect(hydration, `${label}: hydration`).toEqual([]); };
}

export async function resetPage(context, page) {
  await context.clearCookies();
  if (page.url().startsWith("http")) await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.mouse.move(0, 0);
}

export async function ready(page, { guest = false, shell = true } = {}) {
  await expect(page.locator("#main-content")).toBeVisible();
  await expect(page.locator("#__next_error__, .next-error-h1")).toHaveCount(0);
  if (shell) {
    if (new URL(page.url()).pathname === "/ranking") await expect(page.locator("#main-content .ranking-board")).toBeVisible();
    // These states are produced by effects in three separate hydrated components.
    await expect(page.locator('.main-nav a[href="/community"]')).toBeVisible();
    await expect(page.locator(".visitor-banner strong")).toHaveText("1,234");
    await expect(page.locator(".main-nav .nav-account-entry")).toHaveAttribute("aria-label", guest ? "邮箱登录" : /我的账号/);
    if (new URL(page.url()).pathname === "/") await expect(page.locator(".home-checkin-pill.is-action")).toBeVisible();
  }
  await page.waitForFunction(() => document.fonts.status === "loaded", null, { timeout: 15000 });
  await page.waitForFunction(() => [...document.querySelectorAll('.brand-logo')].every(i => i.complete && i.naturalWidth > 0));
}

export async function navigate(page, base, path, options) {
  const response = await page.goto(`${base}${path}`, { waitUntil: "domcontentloaded", timeout: 15000 });
  expect(response?.status(), `${path}: HTTP status`).toBe(200);
  expect(new URL(page.url()).pathname, `${path}: unexpected redirect`).toBe(new URL(path, base).pathname);
  await ready(page, options);
}

export async function openMenu(page) {
  const trigger = page.getByRole("button", { name: "打开牛棚导航" });
  await expect(trigger).toHaveAttribute("aria-expanded", "false");
  await trigger.click();
  await expect(trigger).toHaveAttribute("aria-expanded", "true");
  await expect(page.locator(".site-drawer-layer.is-visible .site-drawer")).toBeVisible();
  await expect.poll(() => page.locator(".site-drawer-layer.is-visible .site-drawer").evaluate((node) => node.getBoundingClientRect().left)).toBeGreaterThanOrEqual(-1);
  return trigger;
}
