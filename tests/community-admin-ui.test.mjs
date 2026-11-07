import { mkdtemp, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { applyAdminUi } from '../deploy/community/apply-admin-ui.mjs';

const roots = [];

afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })));
});

describe('community admin redesign injection', () => {
  it('copies the shared admin shell and route-backed editors into the generated source', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'niuren-admin-ui-'));
    roots.push(root);
    await mkdir(path.join(root, 'vue3-project/src/router'), { recursive: true });
    await mkdir(path.join(root, 'vue3-project/src/components'), { recursive: true });
    await writeFile(path.join(root, 'vue3-project/src/components/ImageViewer.vue'), 'const handleKeydown = (event) => {\n  event.stopPropagation()\n}');

    await applyAdminUi(root);

    const base = path.join(root, 'vue3-project/src');
    const layout = await readFile(path.join(base, 'views/admin/AdminLayout.vue'), 'utf8');
    const crud = await readFile(path.join(base, 'views/admin/components/CrudTable.vue'), 'utf8');
    const form = await readFile(path.join(base, 'views/admin/components/FormModal.vue'), 'utf8');
    const router = await readFile(path.join(base, 'router/index.js'), 'utf8');
    const user = await readFile(path.join(base, 'views/admin/UserManagement.vue'), 'utf8');
    const post = await readFile(path.join(base, 'views/admin/PostManagement.vue'), 'utf8');
    const botDrafts = await readFile(path.join(base, 'views/admin/bots/BotDrafts.vue'), 'utf8');
    const botAccounts = await readFile(path.join(base, 'views/admin/bots/BotAccounts.vue'), 'utf8');

    expect(layout).toContain('admin-ui.css');
    expect(layout).toContain('menuGroups');
    expect(layout).not.toContain('zoom: 0.8');
    expect(crud).toContain('AdminMoreMenu');
    expect(crud).toContain('column.type === \'content\'');
    expect(form).toContain('AdminConfirmDialog');
    expect(form).toContain('validateForm');
    expect(form).toContain('form-grid--two');
    expect(form).toContain('modal--tabbed');
    expect(form).toContain('form-tabs--modal');
    expect(form).toContain('formBodyRef');
    expect(user).toContain("type: 'switch'");
    expect(user).toContain('inline: true');
    expect(post).toContain("group: '发布设置'");
    expect(botDrafts).toContain('<AdminPostPreview');
    expect(botDrafts).toContain('sanitizeContent(form.value.content)');
    expect(botDrafts).not.toContain('v-html="current.body.content"');
    const preview = await readFile(path.join(base, 'views/admin/components/AdminPostPreview.vue'), 'utf8');
    expect(preview).toContain('<DetailCard');
    expect(preview).toContain(':read-only="true"');
    expect(preview).toContain(':disable-auto-fetch="true"');
    for (const relative of ['PostPreviewDrawer.vue']) expect(await readFile(path.join(base,'views/admin/components',relative),'utf8')).toContain('<AdminPostPreview');
    expect(await readFile(path.join(base,'views/admin/CommentAudit.vue'),'utf8')).toContain('<AdminPostPreview');
    expect(botDrafts).toContain('form && !preview');
    expect(botDrafts).not.toContain('<section v-if="preview"');
    // The admin injection replaces the base bot templates: validate the final files.
    expect(botAccounts).toContain("'/post?id='+row.post_id");
    expect(botDrafts).toContain("'/post?id='+current.post_id");
    expect(botAccounts).not.toContain("'/post/'+");
    expect(botDrafts).not.toContain("'/post/'+");
    expect(await readFile(path.join(base, 'components/ImageViewer.vue'), 'utf8')).toContain('if (!props.visible) return');
    expect(router).not.toContain('UserEdit');
    expect(router).not.toContain('PostEdit');
    expect((await stat(path.join(base, 'views/admin/components/AdminDrawer.vue'))).isFile()).toBe(true);
  });
});
