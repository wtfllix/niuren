import assert from 'node:assert/strict';
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright';

const root = fileURLToPath(new URL('../', import.meta.url));
const front = path.join(root, '.local/community/source/vue3-project');
const artifacts = path.join(root, 'artifacts/community-civility');
const html = path.join(front, 'niuren-civility-test.html');
const entry = path.join(front, 'niuren-civility-test.js');
const { createServer } = await import(pathToFileURL(path.join(front, 'node_modules/vite/dist/node/index.js')));
const { default: vue } = await import(pathToFileURL(path.join(front, 'node_modules/@vitejs/plugin-vue/dist/index.mjs')));
let vite;
let browser;

try {
  await mkdir(artifacts, { recursive: true });
  const publish = await readFile(path.join(front, 'src/views/publish/index.vue'), 'utf8');
  const menu = await readFile(path.join(front, 'src/components/menu/CommonMenu.vue'), 'utf8');
  const about = await readFile(path.join(front, 'src/components/modals/AboutModal.vue'), 'utf8');
  assert(publish.includes('class="niuren-civility-reminder"') && publish.includes('to="/civility"'));
  assert(menu.includes("handleMenuClick('civility')") && menu.includes('牛棚文明须知'));
  assert(about.includes('<RouterLink to="/civility">查看牛棚文明须知</RouterLink>'));

  await writeFile(html, '<!doctype html><html lang="zh-CN"><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><div id="app"></div><script type="module" src="/niuren-civility-test.js"></script></html>');
  await writeFile(entry, `import {createApp,h} from 'vue';
import {createPinia} from 'pinia';
import {createRouter,createMemoryHistory,RouterView} from 'vue-router';
import {useUserStore} from './src/stores/user.js';
import CivilitySetup from './src/components/modals/NiurenCivilitySetup.vue';
import CivilityNotice from './src/views/civility/index.vue';
import './src/assets/css/index.css';
const router=createRouter({history:createMemoryHistory(),routes:[
  {path:'/explore',component:{render:()=>h('p',{id:'explore'},'社区首页')}},
  {path:'/civility',component:CivilityNotice},
  {path:'/:pathMatch(.*)*',component:{render:()=>null}}
]});
await router.push('/explore');
const pinia=createPinia();
const app=createApp({render:()=>h('div',[h(RouterView),h(CivilitySetup)])});
app.use(pinia);app.use(router);
useUserStore(pinia).initUserInfo();
app.mount('#app');`);

  vite = await createServer({ root: front, configFile: false, plugins: [vue()], resolve: { alias: { '@': path.join(front, 'src') } }, optimizeDeps: { entries: ['niuren-civility-test.html'] }, server: { host: '127.0.0.1', port: 0 }, logLevel: 'error' });
  await vite.listen();
  const base = `http://127.0.0.1:${vite.httpServer.address().port}`;
  browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 960 } });
  await context.addInitScript(() => {
    localStorage.setItem('token', 'civility-fixture');
    localStorage.setItem('userInfo', JSON.stringify({ id: 7, user_id: 'niu_fixture', nickname: '牛崽测试' }));
  });
  let acknowledged = false;
  let acknowledgements = 0;
  await context.route(url => url.pathname.startsWith('/api/'), async route => {
    const request = route.request();
    const pathname = new URL(request.url()).pathname;
    let data;
    if (pathname === '/api/niuren/profile-setup') data = { needsSetup: false };
    else if (pathname === '/api/niuren/civility' && request.method() === 'GET') {
      data = { currentVersion: 1, acknowledgedVersion: acknowledged ? 1 : 0, acknowledgedAt: acknowledged ? '2026-10-28' : null, needsAck: !acknowledged };
    } else if (pathname === '/api/niuren/civility' && request.method() === 'POST') {
      acknowledgements++;
      acknowledged = true;
      data = { currentVersion: 1, acknowledgedVersion: 1, needsAck: false };
    } else throw new Error(`Unexpected API: ${request.method()} ${pathname}`);
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ code: 200, data }) });
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(`${base}/niuren-civility-test.html`);
  const dialog = page.getByRole('dialog');
  await dialog.waitFor();
  assert.match(await dialog.innerText(), /欢迎大家文明友好发言/);
  assert.match(await dialog.innerText(), /提防网络诈骗/);
  assert.equal(await page.getByRole('button', { name: '确认并进入社区' }).isDisabled(), true);
  await page.screenshot({ path: path.join(artifacts, 'first-entry.png') });

  await page.getByRole('link', { name: '查看完整文明须知' }).click();
  await page.getByRole('heading', { name: '牛棚文明须知', level: 1 }).waitFor();
  assert.equal(await page.locator('dialog[open]').count(), 0);
  assert.match(await page.locator('main').innerText(), /人身攻击/);
  assert.match(await page.locator('main').innerText(), /系统审核/);
  await page.screenshot({ path: path.join(artifacts, 'desktop.png'), fullPage: true, animations: 'disabled' });

  await page.setViewportSize({ width: 390, height: 844 });
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.screenshot({ path: path.join(artifacts, 'mobile.png'), fullPage: true, animations: 'disabled' });
  await page.getByRole('button', { name: '返回社区' }).click();
  await page.locator('#explore').waitFor();
  await dialog.waitFor();
  await page.getByLabel('我已阅读并愿意遵守牛棚文明须知').check();
  await page.getByRole('button', { name: '确认并进入社区' }).click();
  await dialog.waitFor({ state: 'hidden' });
  assert.equal(acknowledgements, 1);
  assert.equal(acknowledged, true);

  await page.reload();
  await page.locator('#explore').waitFor();
  await page.waitForTimeout(200);
  assert.equal(await page.locator('dialog[open]').count(), 0);
  assert.deepEqual(errors, []);
  await writeFile(path.join(artifacts, 'checks.json'), JSON.stringify({
    checks: ['first-entry acknowledgment', 'checkbox required', 'full page', 'mobile overflow', 'publish reminder', 'menu and about entries', 'acknowledgment persistence'],
    acknowledgements,
    pageErrors: errors
  }, null, 2) + '\n');
  console.log(JSON.stringify({ checks: 7, acknowledgements, pageErrors: errors.length }));
  await context.close();
} finally {
  await browser?.close();
  await vite?.close();
  await Promise.all([html, entry].map(file => unlink(file).catch(() => {})));
}
