// SPDX-License-Identifier: AGPL-3.0-or-later
import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

export async function applyCivility(source) {
  const front = path.join(source, 'vue3-project');
  async function edit(file, before, after) {
    const original = await readFile(file, 'utf8');
    if (!original.includes(before)) throw new Error('Civility patch mismatch: ' + path.basename(file));
    await writeFile(file, original.replace(before, after));
  }

  await mkdir(path.join(front, 'src/views/civility'), { recursive: true });
  await mkdir(path.join(front, 'src/content'), { recursive: true });
  await cp(path.join(here, 'CivilityNotice.vue'), path.join(front, 'src/views/civility/index.vue'));
  await cp(path.join(here, 'CivilitySetup.vue'), path.join(front, 'src/components/modals/NiurenCivilitySetup.vue'));
  await cp(path.join(here, 'civility-content.js'), path.join(front, 'src/content/niuren-civility.js'));

  await edit(path.join(front, 'src/router/index.js'), "import Doc from '@/views/doc/index.vue'", "import Doc from '@/views/doc/index.vue'\nimport Civility from '@/views/civility/index.vue'");
  await edit(path.join(front, 'src/router/index.js'), "        {\n          path: 'post-management',", `        {
          path: 'civility',
          name: 'civility',
          component: Civility
        },
        {
          path: 'post-management',`);

  await edit(path.join(front, 'src/App.vue'), "import NiurenProfileSetup from '@/components/modals/NiurenProfileSetup.vue'", "import NiurenProfileSetup from '@/components/modals/NiurenProfileSetup.vue'\nimport NiurenCivilitySetup from '@/components/modals/NiurenCivilitySetup.vue'");
  await edit(path.join(front, 'src/App.vue'), '    <NiurenProfileSetup />', '    <NiurenProfileSetup />\n    <NiurenCivilitySetup />');

  await edit(path.join(front, 'src/components/menu/CommonMenu.vue'), "  if (action === 'about') {", "  if (action === 'civility') {\n    router.push('/civility')\n  } else if (action === 'about') {");
  await edit(path.join(front, 'src/components/menu/CommonMenu.vue'), '  <DropdownItem @click="handleMenuClick(\'about\')">', `  <DropdownItem @click="handleMenuClick('civility')">
    牛棚文明须知
  </DropdownItem>
  <DropdownItem @click="handleMenuClick('about')">`);

  const about = path.join(front, 'src/components/modals/AboutModal.vue');
  await edit(about, '<p>浏览器本地保存社区登录令牌和界面偏好。请在公共设备上主动退出。<a href="https://niu123.net/privacy" target="_blank" rel="noopener noreferrer">查看三千牛棚隐私说明</a>。</p>', '<p>浏览器本地保存社区登录令牌和界面偏好。请在公共设备上主动退出。<a href="https://niu123.net/privacy" target="_blank" rel="noopener noreferrer">查看三千牛棚隐私说明</a>。</p><p>社区欢迎文明友好交流，不欢迎人身攻击、带节奏、网络暴力和网络诈骗。<RouterLink to="/civility">查看牛棚文明须知</RouterLink>。</p>');

  const publish = path.join(front, 'src/views/publish/index.vue');
  await edit(publish, '      <div v-if="isLoggedIn" class="publish-actions">', `      <p v-if="isLoggedIn" class="niuren-civility-reminder">
        发布即表示遵守 <RouterLink to="/civility">牛棚文明须知</RouterLink>：友善表达，拒绝攻击、带节奏和网络暴力。
      </p>
      <div v-if="isLoggedIn" class="publish-actions">`);
  await edit(publish, '\n</style>', `\n\n.niuren-civility-reminder {
  margin: 1.25rem auto 0;
  max-width: 760px;
  padding: 12px 16px;
  border: 1px solid var(--border-color-primary);
  border-radius: 12px;
  color: var(--text-color-secondary);
  font-size: 0.88rem;
  line-height: 1.7;
  text-align: center;
}

.niuren-civility-reminder a {
  color: var(--primary-color);
  font-weight: 600;
}
</style>`);
}
