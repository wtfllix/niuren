import assert from 'node:assert/strict';
import { readFile, readdir, access, mkdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import vm from 'node:vm';
import sharp from 'sharp';

const root = fileURLToPath(new URL('../', import.meta.url));
const source = path.join(root, '.local/community/source');
const front = path.join(source, 'vue3-project');
const back = path.join(source, 'express-project');
const read = file => readFile(file, 'utf8');
const json = async file => JSON.parse(await read(file));
const checks = [];
const require = createRequire(import.meta.url);
const manifest = await json(path.join(front, 'public/manifest.json'));
assert.equal(manifest.name, '三千牛棚社区');
assert.equal(manifest.short_name, '小牛书');
assert.equal(manifest.theme_color, '#344438');
const html = await read(path.join(front, 'index.html'));
const assetSources = await json(path.join(root, 'deploy/community/brand/assets/sources.json'));
const iconVersion = assetSources.sources.icon.sha256.slice(0, 12);
assert(html.includes(`<link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png?v=${iconVersion}">`));
assert(html.includes('<title>小牛书· 分享你的牛棚记忆</title>'));
assert(!html.includes('href="/source.tar.gz"'));
assert(!html.includes('niuren-source-notice'));
assert(!html.includes('社区源码 · XiaoShiLiu / ZTMYO · AGPL-3.0'));
assert.equal((html.match(/name="viewport"/g) || []).length, 1);
for (const icon of manifest.icons) {
  const iconUrl = new URL(icon.src, 'https://community.invalid');
  assert.equal(iconUrl.searchParams.get('v'), iconVersion);
  const iconFile = path.join(front, 'public', iconUrl.pathname);
  const meta = await sharp(iconFile).metadata();
  const [width, height] = icon.sizes.split('x').map(Number);
  assert.equal(meta.width, width); assert.equal(meta.height, height);
  assert.equal(meta.hasAlpha, false, 'Home-screen icons must be opaque');
  assert((await readFile(iconFile)).equals(await readFile(path.join(root, 'deploy/community/brand/assets', iconUrl.pathname))), 'Prepared icon must match the maintained brand asset');
}
assert.equal((await readFile(path.join(front, 'public/logo.ico'))).readUInt16LE(2), 1);
assert.equal(await read(path.join(source, 'LICENSE')), await read(path.join(front, 'public/LICENSE.txt')));
checks.push('title, PWA, favicon dimensions and license');

for (const dir of [front, back]) {
  const pkg = await json(path.join(dir, 'package.json'));
  assert.equal(pkg.author, '@ZTMYO'); assert(pkg.description.includes('三千牛棚社区'));
}
assert.equal((await json(path.join(front, 'package.json'))).scripts.build, 'vite build');
const about = await read(path.join(front, 'src/components/modals/AboutModal.vue'));
for (const required of ['关于小牛书', '本社区基于 XiaoShiLiu', 'https://github.com/ZTMYO/XiaoShiLiu', '@/assets/imgs/ztmyo.png', 'Copyright © 2026 ZTMYO', 'AGPL-3.0', '当前运行版本对应源码', '{{ sourceAddress }}', '/LICENSE.txt']) assert(about.includes(required), required);
assert(!about.includes('href="/source.tar.gz"'), 'About source address must remain plain text');
assert(about.includes('class="source-address"'), 'About source address style missing');
for (const obsolete of ['alcy.cc', 'aa1.cn', 'opendata', '不收集或存储用户的IP']) assert(!about.includes(obsolete), obsolete);
const aboutTemplate = await read(path.join(root, 'deploy/community/brand/about-template.html'));
for (const required of ['内容安全服务', '阿里云', '检测结果用于决定内容是否发布或转人工审核']) assert(aboutTemplate.includes(required), required);
checks.push('author identity, plain-text source address, moderation disclosure, origin and corresponding source');

const configCode = await read(path.join(back, 'config/config.js'));
function config(env = {}) {
  const configModule = { exports: {} };
  vm.runInNewContext(configCode, { module: configModule, process: { env }, __dirname: path.join(back, 'config'), require: name => name === 'mysql2/promise' ? { createPool: () => ({}) } : name === 'dotenv' ? { config() {} } : require(name) });
  return configModule.exports;
}
const defaults = config();
assert.equal(defaults.upload.image.strategy, 'local');
assert.equal(defaults.upload.image.imagehost.apiUrl, '');
assert.equal(defaults.upload.video.strategy, 'local');
assert.equal(defaults.ipLocation.enabled, false);
assert.equal(defaults.ipLocation.api, '');
assert.equal(defaults.sensitiveWordCheck.enabled, true);
assert.equal(defaults.database.database, 'xiaoshiliu');
assert.equal(defaults.email.from.name, '小牛书 · 三千牛棚社区');
assert.equal(config({ EMAIL_ENABLED: 'true' }).email.enabled, true);
assert.equal(config({ SENSITIVE_WORD_CHECK_ENABLED: 'false' }).sensitiveWordCheck.enabled, false);
let requests = 0;
const ipModule = { exports: {} };
vm.runInNewContext(await read(path.join(back, 'utils/ipLocation.js')), { module: ipModule, require: name => {
  assert.equal(name, '../niuren-ip-location.cjs');
  const client = require(path.join(back, 'niuren-ip-location.cjs'));
  return { createIpLocation: () => client.createIpLocation({ env: {}, fetchImpl: async () => { requests++; throw new Error('Unexpected external request'); } }) };
} });
assert.equal(await ipModule.exports.getIPLocation('8.8.8.8'), ''); assert.equal(requests, 0);
checks.push('local storage defaults, optional email, IP opt-in and moderation retained');

let mail;
const emailModule = { exports: {} };
vm.runInNewContext(await read(path.join(back, 'utils/email.js')), { module: emailModule, console: { log() {}, error() {} }, require: name => name === 'nodemailer' ? { createTransport: () => ({ sendMail: async options => { mail = options; return { messageId: 'local-test' }; } }) } : defaults });
await emailModule.exports.sendEmailCode('fixture@example.invalid', '123456');
assert.equal(mail.subject, '【小牛书】邮箱验证');
for (const text of ['三千牛棚社区', '123456', '10 分钟', '如果您没有请求', '#344438']) assert(mail.html.includes(text));
checks.push('email template without sending real mail');

const stickers = await json(path.join(front, 'src/components/emoji-picker/stickers.json'));
assert(stickers.packs.length > 0 && stickers.packs.every(pack => pack.enabled === false));
for (const pack of stickers.packs) {
  const meta = await sharp(path.join(front, 'public', pack.sheet)).metadata();
  assert.equal(meta.width % stickers.columns, 0);
  assert.equal(meta.height / (meta.width / stickers.columns), Math.ceil(pack.items.length / stickers.columns));
}
let stickerCode = await read(path.join(front, 'src/components/emoji-picker/stickers.js'));
stickerCode = stickerCode.replace("import data from './stickers.json'", 'const data = ' + JSON.stringify(stickers)).replace(/export /g, '');
const stickerContext = {};
vm.runInNewContext(stickerCode + `\nglobalThis.result = { active: STICKER_PACKS, historical: findSticker(${JSON.stringify(stickers.packs[0].id)}, "1") };`, stickerContext);
assert.equal(stickerContext.result.active.length, 0);
assert(stickerContext.result.historical, 'Historical stickers must still render');
assert.deepEqual(stickers.plannedPacks.map(x => x.title), ['牛崽心情', '牛棚日常']);
assert(stickers.plannedPacks.every(x => x.enabled === false));
assert((await read(path.join(front, 'src/components/emoji-picker/emojis.json'))).length > 1000);
const avatars = await readdir(path.join(front, 'src/assets/imgs/avatars'));
assert.equal(avatars.length, 24);
const avatar = await readFile(path.join(front, 'src/assets/imgs/avatar.png'));
for (const name of avatars) assert((await readFile(path.join(front, 'src/assets/imgs/avatars', name))).equals(avatar));
checks.push('neutral official avatar compatibility, disabled legacy packs, basic Emoji retained');

const docs = ['OVERVIEW.md', 'API_DOCS.md', 'DEPLOYMENT.md', 'DEVELOPER_GUIDE.md', 'PROJECT_STRUCTURE.md', 'DATABASE_DESIGN.md'];
for (const file of docs) await access(path.join(source, 'doc', file));
const docsRouter = await read(path.join(back, 'routes/docs.js'));
assert(docsRouter.includes("const LANG_SUFFIX = { zh: '' }"));
assert(docsRouter.includes("'/doc'"));
const download = await read(path.join(front, 'src/views/download/index.vue'));
assert(download.includes("const GITHUB_URL = '/source.tar.gz'"));
assert(!download.includes('版本 v1.3.3'));
for (const name of ['generate-data.js', 'update-sample-images.js']) assert((await read(path.join(back, 'scripts', name))).includes('process.exitCode = 1'));
checks.push('Chinese documentation index, actual source download, demo tools disabled');

const residuals = [];
async function scan(dir) {
  for (const item of await readdir(dir, { withFileTypes: true })) {
    const file = path.join(dir, item.name);
    if (item.isDirectory() && !['node_modules', 'dist', 'uploads'].includes(item.name)) await scan(file);
    else if (item.isFile() && /\.(vue|js|cjs|json|css)$/.test(file)) {
      const value = await read(file);
      for (const match of value.matchAll(/["'](@\/assets\/[^"']+)["']/g)) {
        if (!match[1].includes('*')) await access(path.join(front, 'src', match[1].slice(2)));
      }
      for (const [index, line] of value.split('\n').entries()) {
        if (!/小石榴|XiaoShiLiu|ZTMYO|alcy\.cc|aa1\.cn|xinyew|opendata\.baidu/.test(line)) continue;
        const category = /@author|@github|@license|Copyright|copyright|原作者|XiaoShiLiu|ZTMYO/.test(line) ? 'B'
          : file.endsWith('/emoji-picker/stickers.json') || /^\s*(\/\/|\*|<!--)|(?:^|\s)\/\/.*小石榴|COMMENT.*小石榴|IP_LOCATION_PROVIDER_ENDPOINT/.test(line) ? 'C' : 'A';
        residuals.push({ category, file: path.relative(source, file), line: index + 1, text: line.trim() });
        assert.notEqual(category, 'A', `Visible old brand remains: ${file}:${index + 1}`);
      }
    }
  }
}
await scan(path.join(front, 'src'));
await scan(back);
checks.push('all static asset references and classified active frontend/backend brand residuals');
const report = { checks, residuals, productionChanged: false, submitted: false, deployed: false };
await mkdir(path.join(root, 'artifacts/community-brand'), { recursive: true });
await writeFile(path.join(root, 'artifacts/community-brand/checks.json'), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({ passed: checks.length, residuals: residuals.length, unexpectedVisibleOldBrand: 0 }, null, 2));
