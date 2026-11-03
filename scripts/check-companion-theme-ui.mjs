import { chromium, expect } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { checkHttp, launchBrowser } from "./testing/preflight.mjs";

const baseURL = process.env.COMPANION_UI_URL || "http://127.0.0.1:4193";
const key = "niu123.companion.theme";
const output = "/tmp/niuren-companion-ui";
await checkHttp({ baseURL, path: "/companion?preview=1", timeoutMs: 15000,
  validate: html => html.includes('id="companion-theme"') && html.includes("牛崽陪伴预览（模拟）") });
await mkdir(output, { recursive: true });
const browser = await launchBrowser(chromium);
const errors = [];
const colors = { light: "rgb(245, 247, 243)", dark: "rgb(23, 43, 36)" };

function track(page) {
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => {
    if (message.type() === "error" && /hydrat|didn't match/i.test(message.text())) errors.push(message.text());
  });
}
async function checkTheme(page, theme) {
  await expect(page.locator("#companion-theme")).toHaveAttribute("data-companion-theme", theme);
  await expect.poll(() => page.locator("body").evaluate(e => getComputedStyle(e).backgroundColor)).toBe(colors[theme]);
  await expect(page.getByRole("button", { name: theme === "dark" ? "切换到亮色主题" : "切换到深色主题", exact: true })).toBeVisible();
  await expect(page.locator(`.companion-theme-${theme === "dark" ? "sun" : "moon"}`)).toBeVisible();
  await expect(page.locator(`.companion-theme-${theme === "dark" ? "moon" : "sun"}`)).toBeHidden();
}

try {
  // Hold Next's JS: the parsed HTML must already have the correct saved/system
  // palette before React hydration, and hydration must not change it.
  for (const scenario of [
    { system: "light", saved: null, expected: "light" },
    { system: "dark", saved: null, expected: "dark" },
    { system: "dark", saved: "light", expected: "light" },
    { system: "light", saved: "dark", expected: "dark" },
    { system: "dark", saved: "invalid", expected: "dark" },
  ]) {
    const context = await browser.newContext({ colorScheme: scenario.system });
    await context.addInitScript(({ key, saved }) => {
      if (saved !== null) localStorage.setItem(key, saved);
    }, { key, saved: scenario.saved });
    const page = await context.newPage();
    track(page);
    let release;
    const gate = new Promise(resolve => { release = resolve; });
    await page.route("**/_next/static/**/*.js*", async route => { await gate; await route.continue(); });
    try {
      await page.goto(`${baseURL}/companion?preview=1`, { waitUntil: "commit" });
      await expect(page.locator("#companion-theme")).toHaveAttribute("data-companion-theme", scenario.expected);
      await expect.poll(() => page.locator("body").evaluate(e => getComputedStyle(e).backgroundColor)).toBe(colors[scenario.expected]);
    } finally { release(); }
    await page.waitForLoadState("networkidle");
    await checkTheme(page, scenario.expected);
    await context.close();
  }
  console.log("PASS saved/system theme before hydration; no palette flip");

  const context = await browser.newContext({ viewport: { width: 400, height: 768 }, deviceScaleFactor: 1.25, colorScheme: "dark" });
  const page = await context.newPage();
  track(page);
  await page.clock.install({ time: new Date("2026-10-14T00:00:00Z") });
  await page.clock.pauseAt(new Date("2026-10-14T00:00:01Z"));
  await page.goto(`${baseURL}/companion?preview=1`, { waitUntil: "networkidle" });
  await page.addStyleTag({ content: "nextjs-portal{display:none!important}" });
  await page.waitForFunction(() => [...document.querySelectorAll(".cow-companion-visual img")].every(i => i.complete && i.naturalWidth === 1254));
  await page.evaluate(() => document.fonts.ready);
  await checkTheme(page, "dark");
  await page.emulateMedia({ colorScheme: "light" });
  await checkTheme(page, "light");
  expect(await page.evaluate(key => localStorage.getItem(key), key)).toBeNull();
  await page.emulateMedia({ colorScheme: "dark" });
  await checkTheme(page, "dark");

  const geometry = () => page.evaluate(() => Object.fromEntries([
    ".companion-profile", ".companion-user-caption", ".companion-points", ".companion-tabs", ".companion-rankings", ".companion-cow",
  ].map(s => [s, document.querySelector(s).getBoundingClientRect().toJSON()])));
  for (const size of [{ width: 400, height: 768 }, { width: 280, height: 480 }, { width: 420, height: 900 }]) {
    await page.setViewportSize(size);
    await checkTheme(page, "dark");
    const before = await geometry();
    await page.screenshot({ path: `${output}/theme-dark-${size.width}-125.png` });
    await page.getByRole("button", { name: "切换到亮色主题", exact: true }).click();
    await checkTheme(page, "light");
    await page.clock.runFor(200);
    expect(await geometry()).toEqual(before);
    await expect(page.getByTestId("available-points")).toHaveText("8280");
    await expect(page.getByTestId("broadcast-duration")).toHaveText("本场已经一起待了 1 小时 26 分钟");
    await expect(page.locator(".companion-profile")).not.toContainText("今天也一起待着");
    const layout = await page.evaluate(() => {
      const profile = document.querySelector(".companion-profile");
      const toggle = document.querySelector(".companion-theme-toggle").getBoundingClientRect();
      const name = document.querySelector(".companion-display-name").getBoundingClientRect();
      return { overflow: document.documentElement.scrollWidth > innerWidth, overlap: name.right > toggle.left,
        shadow: getComputedStyle(profile).boxShadow,
        points: getComputedStyle(document.querySelector(".companion-point-value")).color };
    });
    expect(layout).toEqual({ overflow: false, overlap: false, shadow: "none", points: "rgb(198, 122, 56)" });
    await expect.poll(() => page.locator('[role="tab"][aria-selected="true"]').evaluate(e => getComputedStyle(e).backgroundColor)).toBe("rgb(231, 240, 235)");
    await page.screenshot({ path: `${output}/theme-light-${size.width}-125.png` });
    await page.clock.runFor(700);
    await expect(page.locator(".cow-companion-visual")).toHaveAttribute("data-state", "active");
    await page.clock.runFor(29300);
    await expect(page.locator(".cow-companion-visual")).toHaveAttribute("data-state", "sleep");
    expect(await geometry()).toEqual(before);
    await page.getByRole("button", { name: "切换到深色主题", exact: true }).click();
    await checkTheme(page, "dark");
  }
  console.log("PASS system changes; light/dark identical layout at 125%; cow state unchanged");

  await page.getByRole("button", { name: "切换到亮色主题", exact: true }).click();
  await page.emulateMedia({ colorScheme: "dark" });
  await checkTheme(page, "light");
  expect(await page.evaluate(key => localStorage.getItem(key), key)).toBe("light");
  await page.reload({ waitUntil: "networkidle" });
  await checkTheme(page, "light");
  const anotherPage = await context.newPage();
  track(anotherPage);
  await anotherPage.goto(`${baseURL}/companion?preview=1`, { waitUntil: "networkidle" });
  await checkTheme(anotherPage, "light");
  await anotherPage.getByRole("button", { name: "切换到深色主题", exact: true }).click();
  await checkTheme(page, "dark");
  await page.emulateMedia({ reducedMotion: "reduce" });
  expect(await page.locator(".companion-theme-sun").evaluate(e => parseFloat(getComputedStyle(e).transitionDuration))).toBeLessThanOrEqual(.001);
  await page.getByRole("button", { name: "公仔商店", exact: true }).focus();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "切换到亮色主题", exact: true })).toBeFocused();
  expect(await page.locator(".companion-theme-toggle").evaluate(e => getComputedStyle(e).outlineWidth)).toBe("2px");
  await context.close();
  console.log("PASS persistence across reload/new tab, cross-tab updates, keyboard focus, reduced motion");

  const blocked = await browser.newContext({ colorScheme: "light" });
  await blocked.addInitScript(() => {
    Object.defineProperty(window, "localStorage", { get() { throw new Error("storage unavailable"); } });
  });
  const blockedPage = await blocked.newPage();
  track(blockedPage);
  await blockedPage.goto(`${baseURL}/companion?preview=1`, { waitUntil: "networkidle" });
  await checkTheme(blockedPage, "light");
  await blockedPage.getByRole("button", { name: "切换到深色主题", exact: true }).click();
  await checkTheme(blockedPage, "dark");
  await blockedPage.emulateMedia({ colorScheme: "light" });
  await checkTheme(blockedPage, "dark");
  await blocked.close();
  expect(errors).toEqual([]);
  console.log("PASS unavailable storage fallback; no hydration/browser errors");
} finally { await browser.close(); }
