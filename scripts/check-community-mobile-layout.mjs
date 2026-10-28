import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium, webkit, devices } from 'playwright';

const root = fileURLToPath(new URL('../', import.meta.url));
const front = path.join(root, '.local/community/source/vue3-project');
const out = path.join(root, 'artifacts/community-mobile-layout');
const { createServer } = await import(pathToFileURL(path.join(front, 'node_modules/vite/dist/node/index.js')));
let vite;
const browsers = [];
const report = { realDevicesTested: false, safeAreaMethod: 'test-only CSS variable override; browser emulation does not expose an iOS Home Indicator',
  standaloneMethod: 'navigator.standalone and matchMedia simulated; not an installed iOS PWA', cases: [], unavailableEngines: [], pageErrors: [] };
const fixture = { id: 7, user_id: 'niu_layout_fixture', nickname: '布局测试用户', avatar: '', follow_count: 0, fans_count: 0, verified: 0 };
const pagination = { page: 1, limit: 20, total: 0, pages: 1 };

async function geometry(page) {
  return page.evaluate(() => {
    const rect = element => {
      const r = element.getBoundingClientRect();
      return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, width: r.width, height: r.height };
    };
    const floating = document.querySelector('.floating-btn-sets');
    const footer = document.querySelector('.footer');
    const ancestors = [];
    for (let node = floating.parentElement; node; node = node.parentElement) {
      const s = getComputedStyle(node);
      ancestors.push({ name: node.className || node.tagName, transform: s.transform, filter: s.filter, perspective: s.perspective,
        overflowX: s.overflowX, overflowY: s.overflowY, contain: s.contain, minHeight: s.minHeight });
    }
    const buttons = [...floating.querySelectorAll('.btn-wrapper')].filter(e => getComputedStyle(e).display !== 'none' && getComputedStyle(e).visibility !== 'hidden');
    return { floating: rect(floating), footer: footer ? rect(footer) : null, notice: rect(document.querySelector('.niuren-source-notice')),
      buttons: buttons.map(e => ({ id: e.id, ...rect(e) })), ancestors, scrollY, width: innerWidth, height: innerHeight,
      overflow: document.documentElement.scrollWidth > innerWidth, bottom: getComputedStyle(floating).bottom,
      standalone: matchMedia('(display-mode: standalone)').matches, icons: [...floating.querySelectorAll('use')].map(e => e.getAttribute('href') || e.getAttribute('xlink:href')) };
  });
}

async function scenario(browser, engine, { name, device, viewport, safe, standalone = false, captureBaseline = false }) {
  console.log(`Checking ${engine}: ${name}`);
  const context = await browser.newContext({ ...device, viewport });
  await context.addInitScript(({ user, standalone }) => {
    localStorage.setItem('token', 'local-layout-fixture');
    localStorage.setItem('userInfo', JSON.stringify(user));
    if (standalone) {
      Object.defineProperty(navigator, 'standalone', { value: true });
      const match = window.matchMedia.bind(window);
      window.matchMedia = query => {
        const result = match(query);
        if (query === '(display-mode: standalone)') Object.defineProperty(result, 'matches', { value: true });
        return result;
      };
    }
    window.__refreshRequests = 0;
    window.addEventListener('floating-btn-reload-request', () => window.__refreshRequests++);
  }, { user: fixture, standalone });
  await context.route(url => url.pathname.startsWith('/api/'), async route => {
    const p = new URL(route.request().url()).pathname;
    let data = {};
    if (p === '/api/auth/me') data = fixture;
    else if (p === '/api/niuren/profile-setup') data = { needsSetup: false };
    else if (p === '/api/categories') data = [{ id: 1, name: '日常', category_title: 'daily' }];
    else if (p.includes('unread')) data = { count: 0, total: 0 };
    else if (p.includes('/posts')) data = { posts: [], pagination };
    else if (p.includes('suggest') || p.includes('tags')) data = [];
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ code: 200, data }) });
  });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  page.on('pageerror', error => report.pageErrors.push({ engine, name, message: error.message }));
  await page.goto(`http://127.0.0.1:${vite.httpServer.address().port}/explore`, { waitUntil: 'networkidle' });
  await page.locator('.floating-btn-sets').waitFor();
  // Only the safe-area value is overridden: actual Vue components, scoped styles and ancestors are used.
  await page.addStyleTag({ content: `:root { --community-safe-area-bottom: ${safe}px; }` });
  const mobile = viewport.width <= 960;
  if (mobile) await page.locator('.footer').waitFor();
  else assert.equal(await page.locator('.footer').count(), 0);
  await page.evaluate(() => {
    const spacer = document.createElement('div'); spacer.style.height = '2400px';
    spacer.dataset.testSpacer = 'true'; document.querySelector('.explore-page').appendChild(spacer);
  });
  let baseline;
  if (captureBaseline) {
    const old = await page.addStyleTag({ content: '.floating-btn-sets { bottom: 60px !important; } .niuren-source-notice { bottom: 4px !important; left: auto !important; right: 8px !important; max-width: none !important; }' });
    baseline = await geometry(page);
    assert(baseline.floating.bottom > baseline.footer.top, 'Old 60px placement did not reproduce overlap');
    await page.screenshot({ path: path.join(out, `${engine}-${name}-before.png`) });
    await old.evaluate(e => e.remove());
  }
  const top = await geometry(page);
  assert(!top.overflow, name + ': horizontal overflow');
  assert(top.ancestors.every(a => a.transform === 'none' && a.filter === 'none' && a.perspective === 'none'), name + ': fixed containing block changed');
  assert(top.icons.some(icon => icon?.endsWith('reload')), name + ': original refresh SVG missing');
  if (mobile) {
    assert(Math.abs(top.footer.height - (48 + safe)) < 1, name + ': nav height must include safe area exactly once');
    assert(Math.abs(top.footer.top - top.floating.bottom - 16) < 1, name + ': expected 16px visual gap');
    assert(top.notice.bottom <= top.footer.top - 3, name + ': source notice overlaps nav');
  } else assert.equal(top.bottom, '60px', name + ': desktop position changed');
  assert(top.notice.bottom <= viewport.height - safe, name + ': source notice overlaps Home Indicator');
  assert(top.notice.left >= 0 && top.notice.right <= viewport.width, name + ': clipped attribution');
  assert((await page.locator('.niuren-source-notice').innerText()).includes('XiaoShiLiu / ZTMYO · AGPL-3.0'));
  // Original filter, scroll shortcut and refresh interactions must still work.
  await page.locator('#button-1 .btn').click();
  await page.waitForFunction(() => document.querySelector('#button-1').classList.contains('active'));
  await page.locator('.skeleton-list').waitFor({ state: 'hidden' });
  await page.evaluate(() => window.scrollTo({ top: 620, behavior: 'instant' }));
  try {
    await page.waitForFunction(() => scrollY >= 600 && getComputedStyle(document.querySelector('#button-2')).display !== 'none', null, { timeout: 4000 });
  } catch (error) {
    console.log(JSON.stringify(await page.evaluate(() => ({ scrollY, height: innerHeight, scrollHeight: document.documentElement.scrollHeight,
      spacer: Boolean(document.querySelector('[data-test-spacer]')), path: location.pathname,
      parents: [...document.querySelectorAll('.explore-page,.explore-main,.content-wrapper,.main-content,.layout-container')].map(e => ({ name: e.className, height: e.clientHeight, scrollHeight: e.scrollHeight, scrollTop: e.scrollTop })) }))));
    throw error;
  }
  const scrolled = await geometry(page);
  assert.equal(scrolled.buttons.length, 3, name + ': all shortcuts must be visible');
  for (const button of scrolled.buttons) {
    assert(button.top >= 0 && button.right <= viewport.width && button.left >= 0, name + ': clipped shortcut');
    if (mobile) assert(button.bottom <= scrolled.footer.top - 15, name + ': shortcut overlaps nav');
    const locator = page.locator('#' + button.id + ' .btn');
    assert(await locator.evaluate(element => {
      const r = element.getBoundingClientRect();
      return element.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
    }), name + ': shortcut occluded by another layer');
  }
  // Touch browsers do not have hover. Reveal only the existing tooltip for clipping measurement.
  const tooltip = await page.addStyleTag({ content: '.floating-btn-sets .tooltip { opacity: 1 !important; visibility: visible !important; }' });
  for (const text of await page.locator('.floating-btn-sets .btn-wrapper:not(.hidden):not(.unshow) .tooltip').all()) {
    const box = await text.boundingBox();
    assert(box.x >= 0 && box.x + box.width <= viewport.width + 1 && box.y >= 0 && box.y + box.height <= viewport.height, name + ': tooltip clipped');
  }
  await page.screenshot({ path: path.join(out, `${engine}-${name}-after.png`) });
  await tooltip.evaluate(e => e.remove());
  await page.locator('#button-2 .btn').click();
  await page.waitForFunction(() => scrollY < 5);
  await page.locator('#button-3 .btn').click();
  await page.waitForFunction(() => window.__refreshRequests === 1);
  await page.locator('.floating-btn-sets').waitFor();
  assert(new URL(page.url()).pathname.startsWith('/explore'), name + ': refresh navigated away from explore');
  report.cases.push({ engine, name, viewport, safeAreaBottom: safe, standaloneSimulated: standalone,
    gap: mobile ? top.footer.top - top.floating.bottom : null, baselineOverlap: baseline ? baseline.floating.bottom - baseline.footer.top : null,
    ancestors: top.ancestors, shortcutsVisible: scrolled.buttons.length, refreshEvents: 1, passed: true });
  await context.close();
}

try {
  await mkdir(out, { recursive: true });
  // Ensure the adapter never edits the refresh component's script or template.
  const upstream = process.env.COMMUNITY_UPSTREAM_SOURCE;
  if (upstream) for (const relative of ['src/views/explore/components/FloatingBtn.vue', 'src/views/layout/components/LayoutFooter.vue']) {
    const before = await readFile(path.join(upstream, 'vue3-project', relative), 'utf8');
    const after = await readFile(path.join(front, relative), 'utf8');
    for (const tag of ['script', 'template']) {
      const pattern = new RegExp(`<${tag}[^>]*>[\\s\\S]*?<\\/${tag}>`);
      assert.equal(after.match(pattern)?.[0], before.match(pattern)?.[0], relative + ': ' + tag + ' changed');
    }
  }
  process.chdir(front);
  vite = await createServer({ root: front, configFile: path.join(front, 'vite.config.js'), server: { host: '127.0.0.1', port: 0 }, logLevel: 'error' });
  await vite.listen();
  const chrome = await chromium.launch({ headless: true }); browsers.push(chrome);
  const cases = [
    { name: 'ios-safari-geometry', device: devices['iPhone 13'], viewport: { width: 390, height: 740 }, safe: 0 },
    { name: 'ios-pwa-geometry', device: devices['iPhone 13'], viewport: { width: 390, height: 844 }, safe: 34, standalone: true, captureBaseline: true },
    { name: 'ios-pwa-landscape', device: devices['iPhone 13 landscape'], viewport: { width: 844, height: 390 }, safe: 21, standalone: true },
    { name: 'small-mobile', device: devices['iPhone SE'], viewport: { width: 320, height: 568 }, safe: 34, standalone: true },
    { name: 'android-chrome', device: devices['Pixel 7'], viewport: { width: 393, height: 851 }, safe: 0 },
    { name: 'desktop', viewport: { width: 1440, height: 960 }, safe: 0 },
    { name: 'desktop-breakpoint', viewport: { width: 961, height: 720 }, safe: 0 },
    { name: 'mobile-breakpoint', viewport: { width: 960, height: 720 }, safe: 21 }
  ];
  for (const item of cases) await scenario(chrome, 'chromium', item);
  let safari;
  try { safari = await webkit.launch({ headless: true, ...(process.env.COMMUNITY_WEBKIT_EXECUTABLE ? { executablePath: process.env.COMMUNITY_WEBKIT_EXECUTABLE } : {}) }); }
  catch { report.unavailableEngines.push({ engine: 'webkit', reason: 'WebKit executable or host libraries unavailable; no real iOS Safari/PWA result claimed' }); }
  if (safari) {
    browsers.push(safari);
    for (const item of cases.slice(0, 4)) await scenario(safari, 'webkit', item);
  }
  assert.deepEqual(report.pageErrors, []);
  await writeFile(path.join(out, 'checks.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify({ casesPassed: report.cases.length, unavailableEngines: report.unavailableEngines, realDevicesTested: false }));
} finally {
  await Promise.all(browsers.map(browser => browser.close()));
  await vite?.close();
}
