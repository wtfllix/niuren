import assert from 'node:assert/strict';
import { mkdir, writeFile, unlink } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright';

const root = fileURLToPath(new URL('../', import.meta.url));
const frontend = path.join(root, '.local/community/source/vue3-project');
const { createServer } = await import(pathToFileURL(path.join(frontend, 'node_modules/vite/dist/node/index.js')));
const { default: vue } = await import(pathToFileURL(path.join(frontend, 'node_modules/@vitejs/plugin-vue/dist/index.mjs')));
const html = path.join(frontend, 'niuren-profile-test.html');
const entry = path.join(frontend, 'niuren-profile-test.js');
const artifacts = path.join(root, 'artifacts/community-profile');
let server, browser;
try {
  await mkdir(artifacts, { recursive: true });
  await writeFile(html, '<!doctype html><html lang="zh-CN"><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>社区资料设置验收</title><div id="app"></div><script type="module" src="/niuren-profile-test.js"></script></html>');
  await writeFile(entry, `import {createApp,h} from 'vue';
import {createPinia} from 'pinia';
import {createRouter,createMemoryHistory} from 'vue-router';
import {useUserStore} from './src/stores/user.js';
import ProfileSetup from './src/components/modals/NiurenProfileSetup.vue';
import './src/assets/css/index.css';
const router=createRouter({history:createMemoryHistory(),routes:[{path:'/:pathMatch(.*)*',component:{render:()=>null}}]});
await router.push(new URL(location).searchParams.has('admin')?'/admin':'/');
const app=createApp({setup(){const store=useUserStore();store.initUserInfo();return()=>h('main',[h('p',{'data-testid':'nickname'},store.userInfo?.nickname),h(ProfileSetup)])}});
app.use(createPinia());app.use(router);app.mount('#app');`);
  server = await createServer({ root: frontend, configFile: false, plugins: [vue()], resolve: { alias: { '@': path.join(frontend, 'src') } }, optimizeDeps: { entries: ['niuren-profile-test.html'] }, server: { host: '127.0.0.1', port: 0 }, logLevel: 'error' });
  await server.listen();
  const base = `http://127.0.0.1:${server.httpServer.address().port}`;
  browser = await chromium.launch({ headless: true });
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Zl1sAAAAASUVORK5CYII=', 'base64');
  const accounts = new Map();
  const errors = [];
  async function open(id, { mobile = false, admin = false } = {}) {
    if (id && !accounts.has(id)) accounts.set(id, { done: false, nickname: '主站昵称', avatar: '', uploads: 0, saves: 0, completions: 0, reads: 0 });
    const context = await browser.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 960 } });
    await context.addInitScript(({ id }) => {
      if (id && !localStorage.getItem('token')) {
        localStorage.setItem('token', `fixture-${id}`);
        localStorage.setItem('userInfo', JSON.stringify({ id, user_id: `niu_${id}`, nickname: '主站昵称', avatar: '' }));
      }
    }, { id });
    await context.route(url => url.pathname.startsWith('/api/'), async route => {
      const req = route.request();
      const key = Number(req.headers().authorization?.replace('Bearer fixture-', ''));
      const account = accounts.get(key);
      const pathname = new URL(req.url()).pathname;
      let data = {}, status = 200, message = '';
      if (!account) status = 401;
      else if (pathname === '/api/niuren/profile-setup' && req.method() === 'GET') {
        account.reads++; data = { needsSetup: !account.done };
      } else if (pathname === '/api/niuren/profile-setup') {
        account.completions++;
        if (account.failCompletion) { status = 503; message = '设置未保存，请重试。'; }
        else { account.done = true; data = { needsSetup: false }; }
      } else if (pathname === '/api/upload/single') {
        account.uploads++; assert.match(req.postDataBuffer().toString(), /filename="avatar.png"/);
        data = { url: '/mock-avatar.png' };
      } else if (pathname === `/api/users/niu_${key}` && req.method() === 'PUT') {
        account.saves++;
        if (account.failSave) { status = 503; message = '资料保存失败，请重试。'; }
        else { Object.assign(account, req.postDataJSON()); data = { id: key, user_id: `niu_${key}`, nickname: account.nickname, avatar: account.avatar }; }
      } else throw new Error(`Unexpected API: ${req.method()} ${pathname}`);
      await route.fulfill({ status, contentType: 'application/json', body: JSON.stringify({ code: status, message, data }) });
    });
    await context.route('**/mock-avatar.png', route => route.fulfill({ contentType: 'image/png', body: png }));
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    page.on('pageerror', error => errors.push(error.message));
    const setupResponse = id && !admin ? page.waitForResponse(r => r.url().endsWith('/api/niuren/profile-setup')) : null;
    await page.goto(`${base}/niuren-profile-test.html${admin ? '?admin=1' : ''}`);
    if (setupResponse) {
      try { await setupResponse; }
      catch (failure) { throw new Error(`Setup page did not initialize: ${errors.join('; ') || failure.message}`); }
    }
    await page.getByTestId('nickname').waitFor({ state: 'attached' });
    return { context, page };
  }
  const { page, context } = await open(7);
  const dialog = page.getByRole('dialog');
  await dialog.waitFor();
  assert.equal(await page.getByLabel('社区昵称', { exact: true }).inputValue(), '主站昵称');
  assert.match(await dialog.innerText(), /不影响主站资料/);
  await page.screenshot({ path: path.join(artifacts, 'desktop.png') });
  await page.keyboard.press('Shift+Tab');
  assert(await page.evaluate(() => document.querySelector('dialog').contains(document.activeElement)), 'Keyboard focus escaped the modal');
  await page.getByLabel('选择社区头像').setInputFiles({ name: 'avatar.svg', mimeType: 'image/svg+xml', buffer: Buffer.from('<svg/>') });
  await page.getByRole('alert').waitFor();
  assert.equal(accounts.get(7).uploads, 0);
  await page.getByLabel('选择社区头像').setInputFiles({ name: 'avatar.png', mimeType: 'image/png', buffer: png });
  await page.getByLabel('社区昵称', { exact: true }).fill('   ');
  await page.getByRole('button', { name: '保存并进入' }).click();
  assert.equal(accounts.get(7).saves, 0);
  await page.getByLabel('社区昵称', { exact: true }).fill('社区里的昵称');
  accounts.get(7).failSave = true;
  await page.getByRole('button', { name: '保存并进入' }).click();
  await page.getByRole('alert').filter({ hasText: '资料保存失败' }).waitFor();
  assert.equal(accounts.get(7).done, false);
  assert.equal(await page.getByTestId('nickname').innerText(), '主站昵称', 'Failed saves must not update the cached profile');
  accounts.get(7).failSave = false;
  accounts.get(7).failCompletion = true;
  await page.getByRole('button', { name: '保存并进入' }).click();
  await page.getByRole('alert').filter({ hasText: '设置未保存' }).waitFor();
  accounts.get(7).failCompletion = false;
  await page.getByRole('button', { name: '保存并进入' }).click();
  await dialog.waitFor({ state: 'hidden' });
  assert.equal(accounts.get(7).uploads, 1, 'Retries uploaded the same avatar more than once');
  assert.equal(accounts.get(7).nickname, '社区里的昵称');
  assert.equal(await page.getByTestId('nickname').innerText(), '社区里的昵称');
  await Promise.all([page.waitForResponse(r => r.url().endsWith('/api/niuren/profile-setup')), page.reload()]);
  assert.equal(await page.locator('dialog[open]').count(), 0);
  await context.close();
  const other = await open(7);
  await other.page.waitForFunction(() => document.querySelector('dialog'));
  assert.equal(await other.page.locator('dialog[open]').count(), 0, 'Setup reappeared in another browser context');
  await other.context.close();
  const mobile = await open(8, { mobile: true });
  await mobile.page.getByRole('dialog').waitFor();
  await mobile.page.screenshot({ path: path.join(artifacts, 'mobile.png') });
  assert(await mobile.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Mobile page overflows');
  await mobile.page.getByRole('button', { name: '稍后设置' }).click();
  await mobile.page.getByRole('dialog').waitFor({ state: 'hidden' });
  assert.equal(accounts.get(8).done, true);
  assert.equal(accounts.get(8).saves, 0, 'Skipping changed profile data');
  await mobile.context.close();
  const escape = await open(9);
  await escape.page.getByRole('dialog').waitFor();
  await escape.page.keyboard.press('Escape');
  await escape.page.getByRole('dialog').waitFor({ state: 'hidden' });
  assert.equal(accounts.get(9).done, true);
  await escape.context.close();
  const admin = await open(10, { admin: true });
  assert.equal(accounts.get(10).reads, 0, 'Admin pages queried user setup');
  assert.equal(await admin.page.locator('dialog[open]').count(), 0);
  await admin.context.close();
  const anonymous = await open(null);
  assert.equal(await anonymous.page.locator('dialog[open]').count(), 0);
  await anonymous.context.close();
  assert.deepEqual(errors, []);
  console.log('Community profile UI passed: nickname/avatar save, validation, retry, skip/Escape, cross-browser dismissal, mobile layout and admin/guest exclusion.');
} finally {
  await browser?.close();
  await server?.close();
  await Promise.all([html, entry].map(file => unlink(file).catch(() => {})));
}
