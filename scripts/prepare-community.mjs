import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { access, cp, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { applyBrand } from '../deploy/community/brand/apply.mjs';
import { applyModeration } from '../deploy/community/apply-moderation.mjs';
import { applyBots } from '../deploy/community/apply-bots.mjs';
import { applyAdminUi } from '../deploy/community/apply-admin-ui.mjs';
import { applyPublication } from '../deploy/community/apply-publication.mjs';
import { applyCivility } from '../deploy/community/apply-civility.mjs';
import { applyImages } from '../deploy/community/apply-images.mjs';
import { applyRecommendation } from '../deploy/community/apply-recommendation.mjs';
import { applyBilibili } from '../deploy/community/apply-bilibili.mjs';
import { fileURLToPath } from 'node:url';

const commit = '2a499ffe55ffa5a40bb102c14681fa96199300df';
const checksum = '151fb1bff0b7438ffd3dc451d1cecd9517c295b145a699005d825367a5cb7634';
const root = fileURLToPath(new URL('../', import.meta.url));
const adapter = path.join(root, 'deploy/community');
const output = path.join(root, '.local/community/source');
const scratch = await mkdtemp(path.join(tmpdir(), 'niuren-community-'));
const args = process.argv.slice(2);
if (args.length && (args.length !== 2 || args[0] !== '--archive')) throw new Error('Usage: node scripts/prepare-community.mjs [--archive file]');

async function patch(file, before, after) {
  const input = await readFile(file, 'utf8');
  if (!input.includes(before)) throw new Error(`Upstream patch no longer matches: ${path.basename(file)}`);
  await writeFile(file, input.replace(before, after));
}

try {
  const archive = args.length ? path.resolve(args[1]) : path.join(scratch, 'upstream.tar.gz');
  if (!args.length) execFileSync('curl', ['-sS', '--fail', '--location', '--output', archive, `https://codeload.github.com/ZTMYO/XiaoShiLiu/tar.gz/${commit}`], { stdio: 'inherit' });
  if (createHash('sha256').update(await readFile(archive)).digest('hex') !== checksum) throw new Error('Upstream archive checksum mismatch');
  execFileSync('tar', ['-xzf', archive, '-C', scratch]);
  const source = path.join(scratch, `XiaoShiLiu-${commit}`);
  const backend = path.join(source, 'express-project');
  const frontend = path.join(source, 'vue3-project');
  await patch(path.join(backend, 'app.js'), '// 导入路由模块', "const niuren = require('./niuren-bridge.cjs');\nniuren.installAuth();\nconst media = require('./niuren-media.cjs');\nmedia.installUploads();\n\n// 导入路由模块");
  await patch(path.join(backend, 'app.js'), "app.use('/api/auth', authRoutes);", "niuren.mount(app);\napp.use('/api/auth', authRoutes);");
  await patch(path.join(backend, 'app.js'), "app.use('/api/files', filesRoutes);", "media.mount(app);\napp.use('/api/files', filesRoutes);");
  // Pending/rejected posts must be visible only to their author.
  await patch(path.join(backend, 'routes/posts.js'), 'if (status === 1) {', 'if (status !== 0) {');
  await patch(path.join(backend, 'routes/users.js'), "if (statusFilter === 'all') {", "if (statusFilter === 'all' && currentUserId === userId) {");
  await patch(path.join(backend, 'app.js'), "app.set('trust proxy', config.server.trustProxy);", "app.set('trust proxy', 1); // Only the private frontend proxy is trusted.");
  const sql = path.join(backend, 'scripts/init-database.sql');
  await patch(sql, "INSERT INTO `admin` (`username`, `password`) VALUES \n('admin', '8d969eef6ecad3c29a3a629280e686cf0c3f5d5a86aff3ca12020c923adc6c92')\nON DUPLICATE KEY UPDATE `username` = VALUES(`username`);", '-- No default administrator. Provision a unique administrator before launch.');
  await cp(path.join(adapter, 'bridge.cjs'), path.join(backend, 'niuren-bridge.cjs'));
  await cp(path.join(adapter, 'admin-bridge.cjs'), path.join(backend, 'niuren-admin-bridge.cjs'));
  await cp(path.join(adapter, 'media.cjs'), path.join(backend, 'niuren-media.cjs'));
  await cp(path.join(adapter, 'ip-location.cjs'), path.join(backend, 'niuren-ip-location.cjs'));
  await cp(path.join(adapter, 'media-cli.cjs'), path.join(backend, 'niuren-media-cli.cjs'));
  await cp(path.join(adapter, 'bootstrap-admin.cjs'), path.join(backend, 'niuren-bootstrap-admin.cjs'));
  await cp(path.join(adapter, 'media-cleanup.cjs'), path.join(backend, 'utils/fileCleanup.js'));
  await cp(path.join(adapter, 'auth-store.js'), path.join(frontend, 'src/stores/auth.js'));
  await cp(path.join(adapter, 'bootstrap.js'), path.join(frontend, 'src/niuren-bootstrap.js'));
  await cp(path.join(adapter, 'ProfileSetup.vue'), path.join(frontend, 'src/components/modals/NiurenProfileSetup.vue'));
  await cp(path.join(adapter, 'AdminSsoLogin.vue'), path.join(frontend, 'src/components/modals/NiurenAdminSsoLogin.vue'));
  await patch(path.join(frontend, 'src/views/admin/AdminLogin.vue'), "import { useAdminStore } from '@/stores/admin'", "import { useAdminStore } from '@/stores/admin'\nimport NiurenAdminSsoLogin from '@/components/modals/NiurenAdminSsoLogin.vue'");
  await patch(path.join(frontend, 'src/views/admin/AdminLogin.vue'), '<form @submit.prevent="handleSubmit" class="login-form">', '<NiurenAdminSsoLogin variant="desktop" />\n        <form @submit.prevent="handleSubmit" class="login-form">');
  await patch(path.join(frontend, 'src/views/admin/AdminLogin.vue'), '<form @submit.prevent="handleSubmit" class="mobile-form">', '<NiurenAdminSsoLogin variant="mobile" />\n      <form @submit.prevent="handleSubmit" class="mobile-form">');
  await patch(path.join(frontend, 'src/App.vue'), "import { RouterView } from 'vue-router'", "import { RouterView } from 'vue-router'\nimport NiurenProfileSetup from '@/components/modals/NiurenProfileSetup.vue'");
  await patch(path.join(frontend, 'src/App.vue'), '<RouterView />', '<RouterView />\n    <NiurenProfileSetup />');
  // Choose credentials by API ownership, not by the current page's /admin prefix.
  const requestFile = path.join(frontend, 'src/api/request.js');
  await patch(requestFile, "const isAdminRequest = config.url && config.url.includes('/auth/admin/')", "const isAdminRequest = config.url && (config.url.startsWith('/auth/admin/') || config.url.startsWith('/admin/'))");
  await patch(requestFile, "const isInAdminPage = window.location.pathname.startsWith('/admin')", '// Public APIs keep using the ordinary community token on admin pages too.');
  await patch(requestFile, 'if (isAdminRequest || isInAdminPage)', 'if (isAdminRequest)');
  await patch(requestFile, "const isAdminRequest = error.config?.url?.includes('/auth/admin/')", "const isAdminRequest = error.config?.url?.startsWith('/auth/admin/') || error.config?.url?.startsWith('/admin/')");
  await patch(requestFile, 'if (isAdminPage || isAdminRequest)', 'if (isAdminRequest)');
  await patch(requestFile, "window.location.href = '/'", "if (!isAdminPage) window.location.href = '/'");
  await rename(path.join(frontend, 'src/main.js'), path.join(frontend, 'src/main-upstream.js'));
  await writeFile(path.join(frontend, 'src/main.js'), `import { bootstrapNiuren } from './niuren-bootstrap.js'\nbootstrapNiuren().then(() => import('./main-upstream.js')).catch(() => {\n  const message = document.createElement('p')\n  message.textContent = '社区登录未完成，请返回主站重试。'\n  document.getElementById('app').replaceChildren(message)\n})\n`);
  await cp(path.join(adapter, 'nginx.conf'), path.join(frontend, 'nginx.conf'));
  await applyBrand(source);
  await applyModeration(source);
  await applyCivility(source);
  await applyPublication(source);
  await applyBots(source);
  await applyAdminUi(source);
  await applyBilibili(source);
  await applyRecommendation(source);
  await applyImages(source);
  for (const name of ['backend.Dockerfile', 'frontend.Dockerfile', 'bridge.sql', 'media.sql', 'moderation.sql']) await cp(path.join(adapter, name), path.join(source, name));
  await writeFile(path.join(source, '.dockerignore'), '**/node_modules\n**/dist\n**/.env*\n.env*\n.git\n');
  const integration = path.join(source, 'niuren-integration');
  await mkdir(integration);
  // Explicit allowlist: never package the operator's ignored .env.local.
  for (const name of ['.env.example', 'bridge.cjs', 'admin-bridge.cjs', 'bridge.sql', 'media.cjs', 'media-cli.cjs', 'media-cleanup.cjs', 'media.sql', 'bootstrap-admin.cjs', 'backup.sh', 'auth-store.js', 'bootstrap.js', 'ProfileSetup.vue', 'AdminSsoLogin.vue', 'backend.Dockerfile', 'frontend.Dockerfile', 'compose.yaml', 'compose.production.yaml', 'install-site.py', 'release.py', 'smoke.py', 'nginx.conf', 'nginx-site.conf.example']) {
    await cp(path.join(adapter, name), path.join(integration, name));
  }
  await cp(new URL(import.meta.url), path.join(source, 'niuren-integration/prepare-community.mjs'));
  for (const name of ['apply-publication.mjs', 'publication.cjs', 'publication-runtime.cjs', 'comment-review.cjs', 'publication-start.cjs', 'migrate.cjs', 'migrations']) await cp(path.join(adapter,name),path.join(integration,name),{recursive:true});
  for (const name of ['apply-bots.mjs','bots.cjs','bots-runtime.cjs','bot-authority.cjs','bot-ingress.cjs','bot-ingress-runtime.cjs','bots-ui']) await cp(path.join(adapter,name),path.join(integration,name),{recursive:true});
  await cp(path.join(adapter,'apply-admin-preview.mjs'),path.join(integration,'apply-admin-preview.mjs'));
  await cp(path.join(adapter,'apply-admin-ui.mjs'),path.join(integration,'apply-admin-ui.mjs'));
  await cp(path.join(adapter,'admin-ui'),path.join(integration,'admin-ui'),{recursive:true});
  await cp(path.join(adapter, 'brand'), path.join(integration, 'brand'), { recursive: true });
  for (const name of ['apply-images.mjs','image-processing.cjs','image-dependencies.json']) await cp(path.join(adapter,name),path.join(integration,name));
  for (const name of ['apply-recommendation.mjs','recommendation.cjs','recommendation-client.js']) await cp(path.join(adapter,name),path.join(integration,name));
  for (const name of ['apply-bilibili.mjs','apply-bilibili-editor.mjs','bilibili.cjs','bilibili-links.js','bilibili-editor.js','BilibiliCard.vue','BilibiliEditorCard.vue','BilibiliInsert.vue']) await cp(path.join(adapter,name),path.join(integration,name));
  await cp(path.join(adapter, 'ip-location.cjs'), path.join(integration, 'ip-location.cjs'));
  for (const name of ['apply-moderation.mjs', 'moderation.cjs', 'moderation-client.cjs', 'moderation-runtime.cjs', 'moderation.sql', 'ModerationStatus.vue']) await cp(path.join(adapter, name), path.join(integration, name));
  for (const name of ['apply-civility.mjs', 'CivilityNotice.vue', 'CivilitySetup.vue', 'civility-content.js']) await cp(path.join(adapter, name), path.join(integration, name));
  await cp(path.join(root, 'docs/COMMUNITY_RECOMMENDATION.md'), path.join(integration, 'COMMUNITY_RECOMMENDATION.md'));
  await cp(path.join(root, 'docs/COMMUNITY_MEDIA.md'), path.join(integration, 'COMMUNITY_MEDIA.md'));
  await cp(path.join(root, 'docs/COMMUNITY_MODERATION.md'), path.join(integration, 'COMMUNITY_MODERATION.md'));
  await cp(path.join(root, 'docs/COMMUNITY_V1A.md'), path.join(integration, 'COMMUNITY_V1A.md'));
  await cp(path.join(root, 'docs/COMMUNITY_V1C.md'), path.join(integration, 'COMMUNITY_V1C.md'));
  await cp(path.join(root, 'docs/COMMUNITY_V1B.md'), path.join(integration, 'COMMUNITY_V1B.md'));
  await cp(path.join(root, 'docs/COMMUNITY_CIVILITY.md'), path.join(integration, 'COMMUNITY_CIVILITY.md'));
  await cp(path.join(root, 'docs/COMMUNITY_BILIBILI.md'), path.join(integration, 'COMMUNITY_BILIBILI.md'));
  const integrationNotes = [
    'XiaoShiLiu: https://github.com/ZTMYO/XiaoShiLiu',
    `Upstream commit: ${commit}`,
    `Upstream archive SHA-256: ${checksum}`,
    'Adapter: niuren-integration/ (AGPL-3.0-or-later)',
    '',
    'Build the adapted source from this directory:',
    '',
    'docker build -f backend.Dockerfile -t community-backend .',
    'docker build -f frontend.Dockerfile -t community-frontend .',
    '',
    'Runtime: MySQL 8; initialize express-project/scripts/init-database.sql, then bridge.sql, media.sql and moderation.sql; run node niuren-migrate.cjs before starting the backend.',
    'Backend environment: DB_HOST, DB_NAME=xiaoshiliu, DB_USER, DB_PASSWORD, JWT_SECRET (32+ characters), COMMUNITY_SSO_SECRET (different 32+ character secret), NIUREN_SITE_URL, COMMUNITY_URL, CORS_ORIGIN, API_BASE_URL, LOCAL_BASE_URL.',
    'Set COMMUNITY_MEDIA_DIR=/app/uploads and COMMUNITY_MEDIA_WRITE_STORAGE=local. Mount persistent /app/uploads.',
    'Stable file URLs, inventory, verified OSS migration and backups are documented in niuren-integration/COMMUNITY_MEDIA.md.',
    'Optional machine review is disabled by default; configure COMMUNITY_MODERATION_* only after reading niuren-integration/COMMUNITY_MODERATION.md.',
    'Bot content uses direct publication through the restricted /api/internal/bot-content API. Read niuren-integration/COMMUNITY_V1C.md for n8n credentials, media upload and idempotency.',
    'The versioned civility notice and first-entry acknowledgement are documented in niuren-integration/COMMUNITY_CIVILITY.md.',
    'Frontend proxies the backend at backend:3001. The main website implements /api/community/authorize and /api/community/session; see adapter code for the protocol.',
    'Use HTTPS and keep callback access logs disabled. Create an administrator explicitly; no default account is installed.',
    '',
    'The main website is an independent authentication service. No credentials or main website source are included.',
    'This archive is generated before installing dependencies, building dist, or adding runtime configuration.'
  ];
  await writeFile(path.join(source, 'NIUREN-INTEGRATION.md'), integrationNotes.join('\n') + '\n');
  // This is the exact adapted community source used for the image, without runtime secrets.
  const sourceArchive = path.join(scratch, 'community-source.tar.gz');
  execFileSync('tar', ['-czf', sourceArchive, '-C', source, '.']);
  await mkdir(path.join(frontend, 'public'), { recursive: true });
  await cp(sourceArchive, path.join(frontend, 'public/source.tar.gz'));
  await writeFile(path.join(source, '.niuren-generated'), `${commit}\n`);
  await mkdir(path.dirname(output), { recursive: true });
  try {
    await access(output);
    await access(path.join(output, '.niuren-generated'));
    await rm(output, { recursive: true });
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    try { await access(output); throw new Error('Refusing to replace an unmarked source directory'); } catch (check) { if (check.code !== 'ENOENT') throw check; }
  }
  await cp(source, output, { recursive: true });
  console.log(`Prepared XiaoShiLiu ${commit} in .local/community/source`);
} finally {
  await rm(scratch, { recursive: true, force: true });
}
