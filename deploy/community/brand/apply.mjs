// SPDX-License-Identifier: AGPL-3.0-or-later
// Explicit, audited adaptations to the pinned upstream tree, never a repository-wide replacement.
import { readFile, writeFile, cp, mkdir, rename, rm, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
export async function applyBrand(source) {
  const front = path.join(source, 'vue3-project');
  const back = path.join(source, 'express-project');
  const changes = [];
  async function edit(base, file, pairs) {
    const full = path.join(base, file);
    let value = await readFile(full, 'utf8');
    for (const [before, after] of pairs) {
      if (!value.includes(before)) throw new Error(`Brand anchor changed: ${file} (${before.slice(0, 60)})`);
      value = value.split(before).join(after);
    }
    await writeFile(full, value);
    changes.push(path.relative(source, full));
  }
  const copies = JSON.parse(await readFile(path.join(here, 'copy-map.json'), 'utf8'));
  for (const [file, pairs] of Object.entries(copies)) await edit(front, file, pairs);
  await edit(front, 'src/views/admin/AdminLogin.vue', [['小石榴 · 后台管理系统', '小牛书管理后台'], ['>小石榴</h1>', '>小牛书</h1>'], ['XIAOSHILIU · UGC COMMUNITY ADMIN CONSOLE', 'XIAONIUSHU · NIUREN COMMUNITY ADMIN CONSOLE'], ['#ff5f7e', '#93aa8b'], ['#7aa2ff', '#b58b42'], ['#7ee0c0', '#b5c6ad'], ['#ffc46b', '#d4b56d'], ['#b18cff', '#a6947b']]);
  await edit(front, 'index.html', [['<html lang="">', '<html lang="zh-CN">'], ['小石榴 - 你的校园图文部落', '小牛书· 分享你的牛棚记忆'], ['<meta charset="UTF-8">', '<meta charset="UTF-8">\n    <meta name="description" content="分享生活日常、赛事讨论、直播趣事与每一份牛棚回忆。">\n    <meta name="theme-color" content="#344438">'], ['    <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no">', '    <!-- Keep the original responsive viewport and allow browser zoom. -->']]);
  const manifestPath = path.join(front, 'public/manifest.json');
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  // Version every icon reference when its source changes, including Safari's home-screen icon.
  const assetSources = JSON.parse(await readFile(path.join(here, 'assets/sources.json'), 'utf8'));
  const iconVersion = assetSources.sources.icon.sha256.slice(0, 12);
  const iconNames = ['logo.ico', 'favicon-32x32.png', 'favicon-64x64.png', 'apple-touch-icon.png', 'android-icon-192x192.png', 'android-icon-512x512.png'];
  await edit(front, 'index.html', [...iconNames.filter(name => !name.startsWith('android-')), 'manifest.json'].map(name => [`href="/${name}"`, `href="/${name}?v=${iconVersion}"`]));
  for (const icon of manifest.icons) {
    if (!iconNames.includes(icon.src.replace(/^\//, ''))) throw new Error('Unexpected community icon: ' + icon.src);
    icon.src += `?v=${iconVersion}`;
  }
  Object.assign(manifest, { name: '三千牛棚社区', short_name: '小牛书', description: '分享生活日常、赛事讨论、直播趣事与每一份牛棚回忆。', theme_color: '#344438', background_color: '#f8f3e8', lang: 'zh-CN' });
  await writeFile(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
  for (const [base, description] of [[front, '小牛书 · 三千牛棚社区 Vue3 图文交流前端，基于 XiaoShiLiu 二次开发'], [back, '小牛书 · 三千牛棚社区 Express 图文交流后端，基于 XiaoShiLiu 二次开发']]) {
    const file = path.join(base, 'package.json');
    const pkg = JSON.parse(await readFile(file, 'utf8'));
    pkg.description = description; // Keep author, dependency versions and scripts intact.
    await writeFile(file, JSON.stringify(pkg, null, 2) + '\n');
  }
  // Upstream backend omitted chokidar's existing optional Darwin dependency from its lock.
  // Reuse the identical pinned frontend record; do not resolve or upgrade dependencies.
  const frontLock = JSON.parse(await readFile(path.join(front, 'package-lock.json'), 'utf8'));
  const backLock = JSON.parse(await readFile(path.join(back, 'package-lock.json'), 'utf8'));
  if (!backLock.packages['node_modules/fsevents']) {
    const optional = frontLock.packages['node_modules/fsevents'];
    if (optional?.version !== '2.3.3' || !optional.optional) throw new Error('Optional lock repair needs review');
    backLock.packages['node_modules/fsevents'] = optional;
    await writeFile(path.join(back, 'package-lock.json'), JSON.stringify(backLock, null, 2) + '\n');
  }
  await edit(front, '.env.example', [['VITE_APP_TITLE=小石榴图文社区', 'VITE_APP_TITLE=三千牛棚社区']]);
  await edit(front, 'src/App.vue', [["'#ff2442'", "'#344438'"], ["'#b31f35'", "'#1e2821'"], ['rgba(254, 40, 67, 0.3)', 'rgba(52, 68, 56, 0.3)']]);
  await edit(front, 'src/assets/css/theme.css', [['#ff2442', '#344438'], ['#b31f35', '#1e2821'], ['rgba(254, 40, 67, 0.3)', 'rgba(52, 68, 56, 0.3)'], ['--bg-color-primary: #fff;', '--bg-color-primary: #f8f3e8;'], ['--bg-color-secondary: #f7f7f7;', '--bg-color-secondary: #eee9de;'], ['--text-color-primary: #333;', '--text-color-primary: #283128;']]);
  await cp(path.join(here, 'mobile-layout.css'), path.join(front, 'src/assets/css/niuren-mobile-layout.css'));
  await edit(front, 'src/assets/css/index.css', [["@import './theme.css';", "@import './theme.css';\n@import './niuren-mobile-layout.css';"]]);
  // Homepage-only card finish; preserve shared feed behavior and column allocation.
  await edit(front, 'src/components/WaterfallFlow.vue', [
    [':style="{ gap: columnGap + \'px\' }"', ':style="{ gap: \'var(--community-feed-column-gap, \' + columnGap + \'px)\' }"'],
    ['</style>', '\n' + await readFile(path.join(here, 'waterfall-cards.css'), 'utf8') + '\n</style>'],
  ]);
  await edit(front, 'src/views/layout/components/LayoutFooter.vue', [
    ['    height: 48px;', '    height: var(--community-bottom-nav-height);\n    box-sizing: content-box;'],
    ['    padding-bottom: constant(safe-area-inset-bottom);\n    padding-bottom: env(safe-area-inset-bottom);', '    padding-bottom: var(--community-safe-area-bottom);']
  ]);
  // CSS only: preserve the refresh, image-only filter, scroll actions and original SVGs.
  await edit(front, 'src/views/explore/components/FloatingBtn.vue', [['</style>', `@media (max-width: 960px) {
    .floating-btn-sets {
        bottom: calc(var(--community-bottom-nav-height) + var(--community-safe-area-bottom) + 16px);
        right: max(12px, env(safe-area-inset-right, 0px));
    }

    .tooltip {
        box-sizing: border-box;
        width: max-content;
        max-width: calc(100vw - max(12px, env(safe-area-inset-left, 0px)) - max(12px, env(safe-area-inset-right, 0px)) - 50px);
        white-space: normal;
        overflow-wrap: anywhere;
    }
}
</style>`]]);
  // Keep the existing modal structure, animation, author portrait and CSS.
  const aboutFile = path.join(front, 'src/components/modals/AboutModal.vue');
  let about = await readFile(aboutFile, 'utf8');
  about = about.replace(/<template>[\s\S]*?<\/template>/, await readFile(path.join(here, 'about-template.html'), 'utf8'));
  about = about.replace("@/assets/imgs/小石榴.png", '@/assets/imgs/brand-logo.png');
  about = about.replace(/^const (liciUrl|xiaRouUrl|baiduUrl) = .*\n/gm, '');
  about = about.replace("const ztmyoUrl = new URL('@/assets/imgs/ztmyo.png', import.meta.url).href", "const ztmyoUrl = new URL('@/assets/imgs/ztmyo.png', import.meta.url).href\nconst sourceAddress = new URL('/source.tar.gz', window.location.origin).href");
  about = about.replace('</style>', `.source-address {\n  font-family: ui-monospace, SFMono-Regular, Consolas, monospace;\n  font-size: 13px;\n  overflow-wrap: anywhere;\n  user-select: all;\n}\n</style>`);
  await writeFile(aboutFile, about);
  const logoStyles = JSON.parse(await readFile(path.join(here, 'logo-styles.json'), 'utf8'));
  for (const [file, css] of Object.entries(logoStyles)) await edit(front, file, [['</style>', '\n/* User-provided wordmark: preserve aspect ratio and its own transparent outline. */\n' + css + '\n</style>']]);
  await edit(front, 'src/views/download/index.vue', [["const GITHUB_URL = 'https://github.com/ZTMYO/XiaoShiLiu'", "const GITHUB_URL = '/source.tar.gz' // Corresponding source of this modified version."], ['获取源码', '下载当前版本源码'], ['版本 v1.3.3', '网页版 · 暂无独立安装包'], ['让你的创作、分享与交流简单、清晰、高效', '分享生活日常、赛事讨论、直播趣事与每一份牛棚回忆。'], ['#7aa2ff', '#b58b42']]);
  await edit(front, 'src/views/doc/index.vue', [["{ label: 'GitHub 仓库', href: GITHUB_URL }", "{ label: '上游原项目', href: GITHUB_URL }"], ["{ label: '版本发布', href: `${GITHUB_URL}/releases` }", "{ label: '当前版本源码', href: '/source.tar.gz' }"], ["{ label: '问题反馈', href: `${GITHUB_URL}/issues` }", "{ label: '三千牛棚主站', href: 'https://niu123.net' }"], ['Copyright © 2026 ZTMYO. Released under AGPL-3.0 License.', '© 2026 三千牛棚 · Based on XiaoShiLiu by @ZTMYO · AGPL-3.0']]);
  await edit(front, 'src/composables/useSiteLang.js', [["  { value: 'en', label: 'English' },\n  { value: 'zh-Hant', label: '繁體中文' }", '  // Additional languages stay disabled until translated community docs exist.'], ["localStorage.getItem(STORAGE_KEY) || 'zh'", "'zh'"], ['lang.value = value', "lang.value = DOC_LANGS.some(item => item.value === value) ? value : 'zh'"]]);
  await edit(front, 'src/router/index.js', [["name: 'doc_lang',", "name: 'doc_lang',\n      beforeEnter: to => to.params.lang === 'zh' ? true : { path: '/doc/' + (to.params.name || ''), hash: to.hash },"]]);
  await edit(front, 'src/router/index.js', [["const validTabs = ['all', 'post', 'video', 'user']", "const aliases = { post: 'posts', video: 'videos', user: 'users' }\n            if (aliases[to.params.tab]) return next({ name: 'search_result_tab', params: { tab: aliases[to.params.tab] }, query: to.query })\n            const validTabs = ['all', 'posts', 'videos', 'users']"]]);
  await edit(front, 'src/components/EmojiPicker.vue', [['还没有表情包', '牛崽表情准备中'], ['把雪碧图放进 public/stickers/ 并填好 stickers.json', '可以先使用基础 Emoji 和颜文字。']]);
  const stickerFile = path.join(front, 'src/components/emoji-picker/stickers.json');
  const legacyStickers = JSON.parse(await readFile(stickerFile, 'utf8'));
  for (const pack of legacyStickers.packs) pack.enabled = false;
  legacyStickers.plannedPacks = [{ id: 'niuzai-mood', title: '牛崽心情', enabled: false }, { id: 'niupeng-daily', title: '牛棚日常', enabled: false }];
  await writeFile(stickerFile, JSON.stringify(legacyStickers, null, 2) + '\n');
  await edit(front, 'src/components/emoji-picker/stickers.js', [['export const STICKER_PACKS = data.packs.map', 'const ALL_STICKER_PACKS = data.packs.map'], ['// 雪碧图总行数', 'export const STICKER_PACKS = ALL_STICKER_PACKS.filter(pack => pack.enabled !== false)\n\n// 雪碧图总行数'], ['const pack = STICKER_PACKS.find', 'const pack = ALL_STICKER_PACKS.find']]);
  // Remove the inactive sample people from the editor, not any database/user content.
  const profile = 'src/views/user/components/EditProfileModal.vue';
  const profileText = await readFile(path.join(front, profile), 'utf8');
  const demo = profileText.match(/const (\w+) = (?:ref\()?\[\s*\{ id: 1, user_id: 'user001'[\s\S]*?\n\](?:\))?/);
  if (!demo) throw new Error('Sample profile fixture anchor changed');
  await writeFile(path.join(front, profile), profileText.replace(demo[0], `const ${demo[1]} = ${demo[0].includes('ref(') ? 'ref([])' : '[]'}`));
  await edit(back, 'config/config.js', [["process.env.IMAGE_UPLOAD_STRATEGY || 'imagehost'", "process.env.IMAGE_UPLOAD_STRATEGY || 'local'"], ["process.env.IMAGEHOST_API_URL || 'https://api.xinyew.cn/api/360tc'", "process.env.IMAGEHOST_API_URL || ''"], ["process.env.EMAIL_FROM_NAME || '小石榴校园图文社区'", "process.env.EMAIL_FROM_NAME || '小牛书 · 三千牛棚社区'"], ["api: process.env.IP_LOCATION_API || 'https://opendata.baidu.com/api.php',", "enabled: process.env.IP_LOCATION_ENABLED === 'true',\n    api: process.env.IP_LOCATION_API || '',"], ["enabled: process.env.SENSITIVE_WORD_CHECK_ENABLED === 'true'", "enabled: process.env.SENSITIVE_WORD_CHECK_ENABLED !== 'false'"]]);
  await writeFile(path.join(back, 'utils/ipLocation.js'), "// SPDX-License-Identifier: AGPL-3.0-or-later\n// Community adapter: optional Baidu lookup with trusted proxy IPs and bounded timeouts.\nmodule.exports = require('../niuren-ip-location.cjs').createIpLocation();\n");
  await edit(back, '.env.example', [['IMAGE_UPLOAD_STRATEGY=imagehost', 'IMAGE_UPLOAD_STRATEGY=local'], ['IMAGEHOST_API_URL=https://api.xinyew.cn/api/360tc', 'IMAGEHOST_API_URL='], ['EMAIL_FROM_NAME=小石榴校园图文社区', 'EMAIL_FROM_NAME=小牛书 · 三千牛棚社区'], ['IP_LOCATION_API=https://opendata.baidu.com/api.php', 'IP_LOCATION_ENABLED=false\nIP_LOCATION_API='], ['SENSITIVE_WORD_CHECK_ENABLED=false', 'SENSITIVE_WORD_CHECK_ENABLED=true']]);
  await edit(back, 'routes/auth.js', [['小石榴号', '牛崽ID']]);
  await edit(back, 'scripts/local-sensitive-word-check.js', [['小石榴号', '牛崽ID']]);
  await edit(back, 'scripts/init-database.js', [['=== 小石榴图文社区数据库初始化 ===', '=== 三千牛棚社区数据库初始化 ===']]);
  await edit(back, 'utils/email.js', [["subject: '【小石榴校园图文社区】邮箱验证'", "subject: '【小牛书】邮箱验证'"], ['>小石榴校园图文社区</h1>', '>三千牛棚社区</h1>'], ['#333', '#344438'], ['#000000', '#344438'], ['#e0e0e0', '#d9cdb8'], ['padding: 20px;', 'padding: 20px; background: #f8f3e8;'], ['请在10分钟内使用此验证码完成注册。', '验证码有效期为 10 分钟，请在有效期内完成邮箱验证。']]);
  await edit(back, 'routes/docs.js', [["const LANG_SUFFIX = { zh: '', en: '_En', 'zh-Hant': '_zh-Hant' };", "const LANG_SUFFIX = { zh: '' }; // Only verified community translations are exposed."], ["    '/app/doc'", "    '/app/doc',\n    '/doc'"]]);
  // Preserve the sample tools as historical source, but do not ship callable data-mutating demo entrypoints.
  const retired = path.join(source, 'upstream-demo');
  await mkdir(retired);
  await mkdir(path.join(retired, 'service-icons'));
  for (const name of ['栗次元.ico', '夏柔.ico', '百度.ico']) await rename(path.join(front, 'src/assets/imgs', name), path.join(retired, 'service-icons', name));
  for (const name of ['generate-data.js', 'update-sample-images.js']) {
    await rename(path.join(back, 'scripts', name), path.join(retired, name + '.reference'));
    await writeFile(path.join(back, 'scripts', name), "// Original demo retained under upstream-demo/ as source reference only.\nconsole.error('小牛书不提供演示数据灌装或第三方示例图片更新；请使用隔离测试数据。');\nprocess.exitCode = 1;\n");
  }
  const imgLinks = path.join(back, 'imgLinks');
  await rename(imgLinks, path.join(retired, 'imgLinks'));
  await mkdir(imgLinks);
  for (const name of ['avatar_link.txt', 'post_img_link.txt']) await writeFile(path.join(imgLinks, name), '');
  const doc = path.join(source, 'doc');
  await rename(doc, path.join(source, 'upstream-doc')); // Preserve original source and notices; do not serve obsolete guides.
  await cp(path.join(here, 'docs'), doc, { recursive: true });
  await cp(path.join(here, 'README.md'), path.join(source, 'README.md.brand'));
  await rename(path.join(source, 'README.md'), path.join(source, 'UPSTREAM_README.md'));
  await rename(path.join(source, 'README.md.brand'), path.join(source, 'README.md'));
  await cp(path.join(here, 'NOTICE.md'), path.join(source, 'NOTICE.md'));
  await cp(path.join(source, 'LICENSE'), path.join(front, 'public/LICENSE.txt'));
  const assets = path.join(here, 'assets');
  for (const name of ['logo.ico', 'favicon-32x32.png', 'favicon-64x64.png', 'apple-touch-icon.png', 'android-icon-192x192.png', 'android-icon-512x512.png']) await cp(path.join(assets, name), path.join(front, 'public', name));
  for (const [from, to] of [['brand-logo.png', 'brand-logo.png'], ['avatar.png', 'avatar.png'], ['placeholder.png', '未加载.png']]) await cp(path.join(assets, from), path.join(front, 'src/assets/imgs', to));
  const avatarDir = path.join(front, 'src/assets/imgs/avatars');
  await mkdir(avatarDir, { recursive: true });
  for (const file of await readdir(avatarDir)) {
    if (!/^avatar_\d+\.png$/.test(file)) throw new Error('Unexpected upstream avatar asset: ' + file);
    await cp(path.join(assets, 'avatar.png'), path.join(avatarDir, file));
  }
  await rm(path.join(front, 'src/assets/imgs/小石榴.png'));
  // Keep historical paths/IDs intact for existing posts; disabled packs cannot be newly selected.
  await writeFile(path.join(front, 'public/stickers/README.md'), '旧图仅保留历史内容读取兼容，不开放新选择。牛崽心情 / 牛棚日常：等待官方授权雪碧图后启用。当前新选择仅提供基础 Emoji 和颜文字。\n');
  await writeFile(path.join(source, 'BRAND-CHANGES.json'), JSON.stringify({ modifiedAt: '2026-10-27', version: '小牛书品牌适配 V1', copyFiles: changes, otherFiles: ['vue3-project/public/manifest.json', 'vue3-project/public/LICENSE.txt', 'vue3-project/public/logo.ico', 'vue3-project/public/*-icon*.png', 'vue3-project/public/favicon-*.png', 'vue3-project/src/components/modals/AboutModal.vue', 'vue3-project/src/components/emoji-picker/stickers.json', 'vue3-project/src/views/user/components/EditProfileModal.vue', 'vue3-project/src/assets/imgs/brand-logo.png', 'vue3-project/src/assets/imgs/avatar.png', 'vue3-project/src/assets/imgs/未加载.png', 'vue3-project/src/assets/imgs/avatars/avatar_1.png–avatar_24.png', 'vue3-project/package.json', 'express-project/package.json', 'express-project/package-lock.json', 'express-project/scripts/generate-data.js', 'express-project/scripts/update-sample-images.js', 'express-project/imgLinks/*.txt', 'README.md', 'NOTICE.md', 'doc/*.md'], originalAuthor: '@ZTMYO', upstream: 'https://github.com/ZTMYO/XiaoShiLiu', license: 'AGPL-3.0', assets: JSON.parse(await readFile(path.join(assets, 'sources.json'), 'utf8')) }, null, 2) + '\n');
}
