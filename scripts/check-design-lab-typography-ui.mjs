import { chromium, expect } from "@playwright/test";
import { mkdir, readFile, writeFile } from "node:fs/promises";

const base = process.env.DESIGN_LAB_URL || "http://127.0.0.1:3000";
const output = "artifacts/typography";
await mkdir(output, { recursive: true });
const manifest = JSON.parse(await readFile("public/design-lab/fonts/island-v1/sources.json", "utf8"));
const browser = await chromium.launch({ headless: true });
const results = [];
const errors = [];
const hydration = [];
const api = [];
function track(page) {
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => { if (message.type() === "error" && /hydration|hydrated but|didn't match/i.test(message.text())) hydration.push(message.text()); });
}
async function session(page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("DOM.enable"); await cdp.send("CSS.enable");
  return cdp;
}
async function fonts(cdp, selector) {
  const { root } = await cdp.send("DOM.getDocument");
  const { nodeId } = await cdp.send("DOM.querySelector", { nodeId: root.nodeId, selector });
  return (await cdp.send("CSS.getPlatformFontsForNode", { nodeId })).fonts;
}
async function metrics(page) {
  return page.evaluate(() => Object.fromEntries(["#cards article:nth-child(1)", "#cards article:nth-child(2)", "#cards article:nth-child(3)", "#brand-story article", "#brand-story h3", "#brand-story button", "#cards h3"].map(selector => {
    const element = document.querySelector(selector), box = element.getBoundingClientRect(), style = getComputedStyle(element);
    return [selector, { width: box.width, height: box.height, fontSize: style.fontSize, lineHeight: style.lineHeight, padding: style.padding, radius: style.borderRadius, background: style.background, border: style.border, shadow: style.boxShadow, fontFamily: style.fontFamily, fontWeight: style.fontWeight }];
  })));
}
async function full(page, name) { await page.screenshot({ path: `${output}/${name}.png`, fullPage: true, animations: "disabled" }); }
try {
  for (const [device, width, height] of [["desktop", 1440, 1000], ["mobile", 390, 844], ["small-mobile", 320, 740]]) {
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: width < 600, isMobile: width < 600 });
    const page = await context.newPage(); track(page);
    const cdp = await session(page);
    await cdp.send("Network.enable"); await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });
    await page.addInitScript(() => {
      window.__fontShifts = [];
      new PerformanceObserver(list => { for (const entry of list.getEntries()) window.__fontShifts.push({ value: entry.value, recentInput: entry.hadRecentInput, time: entry.startTime }); }).observe({ type: "layout-shift", buffered: true });
    });
    let inLab = true;
    page.on("request", request => { if (inLab && new URL(request.url()).pathname.startsWith("/api/")) api.push(request.url()); });
    const requests = [];
    page.on("request", request => { if (request.url().includes("/design-lab/fonts/island-v1/")) requests.push(request.url()); });
    let release;
    const gate = new Promise(resolve => { release = resolve; });
    await page.route("**/design-lab/fonts/island-v1/*.woff2", async route => { await gate; await route.continue(); });
    await page.goto(`${base}/design-lab/brand-v1?typography=current`, { waitUntil: "networkidle", timeout: 120_000 });
    await page.addStyleTag({ content: "nextjs-portal{display:none!important}" });
    const root = page.locator("[data-niu-font-state]");
    await expect(root).toHaveAttribute("data-niu-type", "current");
    expect(requests).toEqual([]);
    await page.locator("#brand-story").scrollIntoViewIfNeeded();
    for (const image of await page.locator("img:visible").all()) await image.scrollIntoViewIfNeeded();
    await expect.poll(() => page.locator("img:visible").evaluateAll(nodes => nodes.every(node => node.complete && node.naturalWidth > 0))).toBe(true);
    await page.evaluate(() => scrollTo(0, 0));
    const current = await metrics(page);
    const currentFonts = { chinese: await fonts(cdp, "#brand-story h3"), latin: await fonts(cdp, '[data-font-probe="latin"]') };
    const content = await page.locator("#cards").textContent();
    await full(page, `${device}-current`);
    await page.locator("#typography").scrollIntoViewIfNeeded();
    // Viewport captures avoid fixed accessibility-link artifacts on tall element screenshots.
    await page.screenshot({ path: `${output}/${device}-current-specimen.png`, animations: "disabled" });
    await page.getByRole("button", { name: "Island 字体", exact: true }).click();
    await expect(root).toHaveAttribute("data-niu-font-state", "loading");
    const fallbackFonts = await fonts(cdp, '[data-font-probe="chinese"]');
    expect(fallbackFonts.some(font => !font.isCustomFont && font.glyphCount > 0)).toBe(true);
    // Do not wait for pending web fonts: capture the real first-load fallback frame via CDP.
    const coldFrame = await cdp.send("Page.captureScreenshot", { format: "png" });
    await writeFile(`${output}/${device}-loading-fallback.png`, Buffer.from(coldFrame.data, "base64"));
    const start = performance.now(); release();
    await expect(root).toHaveAttribute("data-niu-font-state", "loaded", { timeout: 30_000 });
    await page.evaluate(async () => { await document.fonts.ready; });
    const loadMsAfterRelease = Math.round(performance.now() - start);
    const island = await metrics(page);
    expect(await page.locator("#cards").textContent()).toBe(content);
    for (const selector of Object.keys(current)) {
      for (const key of ["fontSize", "lineHeight", "padding", "radius", "background", "border", "shadow"]) expect(island[selector][key], `${selector} ${key}`).toBe(current[selector][key]);
    }
    const rendered = {};
    for (const role of ["chinese", "body", "latin", "digits"]) rendered[role] = await fonts(cdp, `[data-font-probe="${role}"]`);
    expect(rendered.chinese.some(font => font.isCustomFont && font.familyName.includes("Noto Sans SC") && font.glyphCount > 0)).toBe(true);
    expect(rendered.latin.some(font => font.isCustomFont && font.familyName.includes("Nunito") && font.glyphCount > 0)).toBe(true);
    expect(rendered.digits.some(font => font.isCustomFont && font.familyName.includes("Nunito") && font.glyphCount > 0)).toBe(true);
    expect(await page.locator('[data-font-probe="digits"]').evaluate(node => getComputedStyle(node).fontWeight)).toBe("900");
    expect(await page.locator('[data-font-probe="body"]').evaluate(node => getComputedStyle(node).fontWeight)).toBe("500");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await full(page, `${device}-island`);
    await page.locator("#typography").scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${output}/${device}-island-specimen.png`, animations: "disabled" });
    const count = requests.length;
    expect(count).toBe(6);
    await page.getByRole("button", { name: "Current 字体", exact: true }).click();
    expect(await metrics(page)).toEqual(current);
    await page.getByRole("button", { name: "Island 字体", exact: true }).focus(); await page.keyboard.press("Enter");
    await expect(root).toHaveAttribute("data-niu-type", "island");
    expect(requests.length).toBe(count);
    await page.getByRole("button", { name: "打开演示弹窗", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "给今天留一点好时光" });
    await expect(dialog).toHaveAttribute("data-niu-type", "island");
    expect((await fonts(cdp, "dialog h2")).some(font => font.isCustomFont && font.familyName.includes("Noto Sans SC"))).toBe(true);
    await page.keyboard.press("Escape");
    // A character outside the bundled simplified subset must fall through instead of pretending coverage.
    await page.locator('[data-font-probe="chinese"]').evaluate(element => { element.textContent = "牛崽𠮷"; });
    await page.locator('[data-font-probe="chinese"]').scrollIntoViewIfNeeded();
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const rareCharacter = await fonts(cdp, '[data-font-probe="chinese"]');
    expect(rareCharacter.some(font => !font.isCustomFont && font.glyphCount > 0)).toBe(true);
    await page.locator('[data-font-probe="chinese"]').evaluate(element => { element.textContent = "牛崽的午后放映室"; });
    const resources = await page.evaluate(() => performance.getEntriesByType("resource").filter(entry => entry.name.includes("/design-lab/fonts/island-v1/")).map(entry => ({ name: entry.name.split("/").at(-1), duration: Math.round(entry.duration), transferSize: entry.transferSize, encodedBodySize: entry.encodedBodySize, decodedBodySize: entry.decodedBodySize })));
    const shifts = await page.evaluate(() => window.__fontShifts);
    results.push({ device, width, currentFonts, fallbackFonts, rendered, rareCharacter, requests: count, resources, loadMsAfterRelease, current, island, shifts, overflow: false, restoreExact: true, modal: true });
    console.log(`${device}: font sources, fallback, layout, switch and modal passed`);
    // A client-side return retains the document/font cache; the formal page still must not use Island.
    inLab = false;
    await page.getByRole("link", { name: "回到三千牛棚首页" }).click();
    await page.waitForURL(`${base}/`);
    expect(await page.locator('[data-niu-type="island"]').count()).toBe(0);
    expect(await page.locator("body").evaluate(element => getComputedStyle(element).fontFamily)).not.toContain("Niu Island");
    await context.close();
  }

  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const page = await context.newPage(); track(page);
  await page.route("**/design-lab/fonts/island-v1/*.woff2", route => route.abort());
  await page.goto(`${base}/design-lab/brand-v1?typography=current`, { waitUntil: "networkidle" });
  await page.addStyleTag({ content: "nextjs-portal{display:none!important}" });
  await page.getByRole("button", { name: "Island 字体", exact: true }).click();
  await expect(page.locator("[data-niu-font-state]")).toHaveAttribute("data-niu-font-state", "error");
  const fallback = await fonts(await session(page), '[data-font-probe="chinese"]');
  expect(fallback.some(font => !font.isCustomFont && font.glyphCount > 0)).toBe(true);
  await full(page, "mobile-download-failed");
  await page.unroute("**/design-lab/fonts/island-v1/*.woff2");
  await page.getByRole("button", { name: "Island 字体", exact: true }).click();
  await expect(page.locator("[data-niu-font-state]")).toHaveAttribute("data-niu-font-state", "loaded", { timeout: 30_000 });
  await context.close();
  expect(errors).toEqual([]); expect(hydration).toEqual([]); expect(api).toEqual([]);
  await writeFile(`${output}/results.json`, JSON.stringify({ sourceBytes: manifest.files.filter(file => file.adopted).reduce((sum, file) => sum + file.bytes, 0), results, failedFontFallbackAndRetry: true, errors, hydration, api }, null, 2));
  console.log("All typography checks passed; artifacts/typography/results.json written");
} finally { await browser.close(); }
