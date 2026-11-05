// SPDX-License-Identifier: AGPL-3.0-or-later
// Admin console redesign for the pinned XiaoShiLiu source.
// These files are copied after brand/bots so the shared layout keeps bot navigation.
import { cp, mkdir } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))

const files = [
  'views/admin/AdminLayout.vue',
  'views/admin/AdminManagement.vue',
  'views/admin/UserManagement.vue',
  'views/admin/PostManagement.vue',
  'views/admin/PostAudit.vue',
  'views/admin/CommentAudit.vue',
  'views/admin/ReportAudit.vue',
  'views/admin/AuditManagement.vue',
  'views/admin/AdminMonitor.vue',
  'views/admin/AdminLogin.vue',
  'views/admin/admin-ui.css',
  'views/admin/components/CrudTable.vue',
  'views/admin/components/FormModal.vue',
  'views/admin/components/DetailModal.vue',
  'views/admin/components/AdminConfirmDialog.vue',
  'views/admin/components/AdminMoreMenu.vue',
  'views/admin/components/AdminDrawer.vue',
  'views/admin/components/PostPreviewDrawer.vue',
  'views/admin/components/UserDetailDrawer.vue',
  'views/admin/composables/useAdminScrollLock.js',
  'views/admin/composables/useConfirm.js',
  'views/admin/bots/BotAccounts.vue',
  'views/admin/bots/BotDrafts.vue',
  'components/MessageToast.vue',
  'router/index.js'
]

export async function applyAdminUi(source) {
  const front = path.join(source, 'vue3-project/src')
  for (const relative of files) {
    const target = path.join(front, relative)
    await mkdir(path.dirname(target), { recursive: true })
    await cp(path.join(here, 'admin-ui', relative), target)
  }
}
