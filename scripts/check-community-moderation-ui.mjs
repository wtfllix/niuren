import assert from 'node:assert/strict';
import { mkdir, writeFile, unlink } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import { chromium } from 'playwright';
const root = fileURLToPath(new URL('../', import.meta.url));
const front = path.join(root, '.local/community/source/vue3-project');
const { createServer } = await import(pathToFileURL(path.join(front, 'node_modules/vite/dist/node/index.js')));
const { default: vue } = await import(pathToFileURL(path.join(front, 'node_modules/@vitejs/plugin-vue/dist/index.mjs')));
const html = path.join(front, 'niuren-moderation-test.html');
const entry = path.join(front, 'niuren-moderation-test.js');
const out = path.join(root, 'artifacts/community-moderation');
let browser, server;
try {
  await mkdir(out, { recursive: true });
  await writeFile(html, '<!doctype html><html lang="zh-CN"><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><div id="app"></div><script type="module" src="/niuren-moderation-test.js"></script></html>');
  await writeFile(entry, `import {createApp,h} from 'vue';import Status from './src/views/admin/components/NiurenModerationStatus.vue';import './src/assets/css/index.css';createApp({render:()=>h('main',{style:'padding:24px'},[h('h1','图文机审'),h(Status,{postId:7})])}).mount('#app');`);
  server = await createServer({ root: front, configFile: false, plugins: [vue()], resolve: { alias: { '@': path.join(front, 'src') } },
    optimizeDeps: { entries: ['niuren-moderation-test.html'] }, server: { host: '127.0.0.1', port: 0 }, logLevel: 'error' });
  await server.listen();
  const base = `http://127.0.0.1:${server.httpServer.address().port}`;
  browser = await chromium.launch({ headless: true });
  const context = await browser.newContext();
  await context.addInitScript(() => localStorage.setItem('admin_token', 'fixture-admin'));
  const page = await context.newPage();
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  let result = { state: 'pending', result: null }, fail = false, calls = 0;
  await page.route('**/api/admin/niuren-moderation/7', route => {
    calls++;
    assert.equal(route.request().headers().authorization, 'Bearer fixture-admin');
    return route.fulfill({ status: fail ? 503 : 200, contentType: 'application/json', body: JSON.stringify({ code: fail ? 503 : 200, data: result }) });
  });
  await page.goto(base + '/niuren-moderation-test.html');
  await page.getByText('等待机审', { exact: true }).waitFor();
  result = { state: 'review', result: { reason: 'risk_detected', checks: [{ key: 'image-1', riskLevel: 'medium', labels: [{ label: 'test', description: '疑似广告引流' }] }] } };
  await page.getByRole('button', { name: '刷新结果' }).click();
  await page.getByText('图片 2： 疑似广告引流').waitFor();
  await page.screenshot({ path: path.join(out, 'desktop.png') });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: path.join(out, 'mobile.png') });
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  fail = true; await page.getByRole('button', { name: '刷新结果' }).click();
  await page.getByText('机审结果读取失败', { exact: true }).waitFor();
  fail = false; result = { state: 'retry', result: { reason: 'provider_unavailable' } };
  await page.getByRole('button', { name: '刷新结果' }).click();
  await page.getByText('接口暂不可用，等待重试', { exact: true }).waitFor();
  result = { state: 'disabled', result: null };
  await page.getByRole('button', { name: '刷新结果' }).click();
  await page.getByText('机审未启用', { exact: true }).waitFor();
  assert.deepEqual(errors, []);
  await writeFile(path.join(out, 'checks.json'), JSON.stringify({ calls, errors, checks: ['admin authentication', 'pending', 'risk labels', 'mobile overflow', 'failure', 'retry', 'disabled'] }, null, 2) + '\n');
  console.log(JSON.stringify({ checks: 7, pageErrors: errors.length }));
} finally {
  await browser?.close(); await server?.close();
  await Promise.all([html, entry].map(file => unlink(file).catch(() => {})));
}
