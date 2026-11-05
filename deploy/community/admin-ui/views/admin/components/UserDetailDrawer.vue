<!-- SPDX-License-Identifier: AGPL-3.0-or-later -->
<template>
  <AdminDrawer :visible="visible" :title="user ? `${user.nickname || '用户'} · ${user.user_id || ''}` : '用户详情'"
    description="查看账号状态与公开资料；不会在抽屉内直接修改未确认的字段。" size="md"
    @update:visible="emit('update:visible', $event)" @close="emit('update:visible', false)">
    <div v-if="loading" class="admin-loading" role="status">
      <span class="admin-skeleton-line" style="width: 60%" />
      <span>正在加载用户资料…</span>
    </div>
    <div v-else-if="error" class="admin-alert admin-alert--error" role="alert">
      <span>{{ error }}</span>
      <button type="button" class="admin-btn admin-btn--sm" @click="load">重试</button>
    </div>
    <div v-else-if="user" class="user-detail">
      <div class="user-summary">
        <img :src="user.avatar || fallbackAvatar" :alt="`${user.nickname || '用户'}的头像`" class="user-avatar" />
        <div class="user-summary__text">
          <h3>{{ user.nickname || '未设置昵称' }}</h3>
          <p class="admin-muted">{{ user.user_id || '—' }} · ID {{ user.id }}</p>
          <div class="status-row">
            <span class="admin-status" :class="statusClass">{{ statusLabel }}</span>
            <span class="admin-status admin-status--muted">{{ user.verified ? (user.verified === 1 ? '官方认证' : '个人认证') : '未认证' }}</span>
          </div>
        </div>
      </div>

      <section class="detail-section">
        <h4>账号</h4>
        <dl>
          <div><dt>邮箱</dt><dd>{{ user.email || '—' }}</dd></div>
          <div><dt>账号状态</dt><dd>{{ user.is_active ? '正常' : '停用' }}</dd></div>
          <div><dt>注册时间</dt><dd>{{ formatDate(user.created_at) }}</dd></div>
          <div><dt>属地</dt><dd>{{ user.location || '—' }}</dd></div>
        </dl>
      </section>

      <section class="detail-section">
        <h4>公开资料</h4>
        <dl>
          <div class="detail-wide"><dt>简介</dt><dd class="pre-line">{{ user.bio || '—' }}</dd></div>
          <div><dt>关注</dt><dd>{{ user.follow_count ?? 0 }}</dd></div>
          <div><dt>粉丝</dt><dd>{{ user.fans_count ?? 0 }}</dd></div>
          <div><dt>获赞</dt><dd>{{ user.like_count ?? 0 }}</dd></div>
          <div><dt>性别</dt><dd>{{ user.gender || '—' }}</dd></div>
          <div><dt>星座</dt><dd>{{ user.zodiac_sign || '—' }}</dd></div>
          <div><dt>MBTI</dt><dd>{{ user.mbti || '—' }}</dd></div>
          <div><dt>学历/专业</dt><dd>{{ [user.education, user.major].filter(Boolean).join(' · ') || '—' }}</dd></div>
        </dl>
      </section>

      <section v-if="isBanned" class="detail-section detail-section--warning">
        <h4>当前封禁</h4>
        <dl>
          <div class="detail-wide"><dt>原因</dt><dd class="pre-line">{{ user.ban_reason || '未记录' }}</dd></div>
          <div><dt>结束时间</dt><dd>{{ user.ban_end_time ? formatDate(user.ban_end_time) : '永久' }}</dd></div>
          <div><dt>封禁时间</dt><dd>{{ formatDate(user.ban_created_at) }}</dd></div>
        </dl>
      </section>
    </div>

    <template #footer>
      <button type="button" class="admin-btn" @click="emit('update:visible', false)">关闭</button>
      <button v-if="user && isBanned" type="button" class="admin-btn" :disabled="busy" @click="emit('unban', user)">
        解封
      </button>
      <button v-else-if="user" type="button" class="admin-btn admin-btn--danger" :disabled="busy" @click="emit('ban', user)">
        封禁
      </button>
      <button type="button" class="admin-btn admin-btn--primary" :disabled="!user || busy" @click="emit('edit', user)">
        编辑资料
      </button>
    </template>
  </AdminDrawer>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import AdminDrawer from './AdminDrawer.vue'
import request from '@/api/request'
import { getDefaultAvatar } from '@/utils/imageUtils'

const props = defineProps({
  visible: { type: Boolean, default: false },
  userId: { type: [String, Number], default: null }
})
const emit = defineEmits(['update:visible', 'edit', 'ban', 'unban'])
const user = ref(null)
const loading = ref(false)
const error = ref('')
const busy = ref(false)
const fallbackAvatar = getDefaultAvatar('0')

const isBanned = computed(() => user.value && [0, 3].includes(Number(user.value.ban_status)))
const statusLabel = computed(() => {
  if (!user.value) return ''
  if (isBanned.value) return user.value.ban_status === 3 ? '永久封禁' : '封禁中'
  return user.value.is_active ? '正常' : '停用'
})
const statusClass = computed(() => isBanned.value ? 'admin-status--danger' : (user.value?.is_active ? 'admin-status--success' : 'admin-status--muted'))

function formatDate(value) {
  if (!value) return '—'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString('zh-CN')
}

async function load() {
  if (!props.userId) return
  loading.value = true
  error.value = ''
  try {
    const result = await request.get(`/admin/users/${props.userId}`)
    if (!result?.success) throw new Error(result?.message || '加载用户失败')
    user.value = result.data
  } catch (failure) {
    error.value = failure?.message || '加载用户失败，请重试'
    user.value = null
  } finally {
    loading.value = false
  }
}

watch(() => [props.visible, props.userId], ([visible]) => {
  if (visible) load()
}, { immediate: true })
</script>

<style scoped>
.user-summary { display: flex; gap: 16px; align-items: center; padding-bottom: 20px; border-bottom: 1px solid var(--border-color-primary); }
.user-avatar { width: 64px; height: 64px; border-radius: 16px; object-fit: cover; background: var(--bg-color-secondary); }
.user-summary__text { min-width: 0; }
.user-summary h3 { margin: 0 0 4px; font-size: 19px; color: var(--text-color-primary); overflow-wrap: anywhere; }
.user-summary p { margin: 0 0 8px; }
.status-row { display: flex; flex-wrap: wrap; gap: 6px; }
.detail-section { padding: 18px 0; border-bottom: 1px solid var(--border-color-primary); }
.detail-section:last-child { border-bottom: 0; padding-bottom: 0; }
.detail-section h4 { margin: 0 0 12px; font-size: 14px; color: var(--text-color-primary); }
.detail-section dl { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px 16px; margin: 0; }
.detail-section dl > div { min-width: 0; }
.detail-section .detail-wide { grid-column: 1 / -1; }
.detail-section dt { margin-bottom: 2px; color: var(--text-color-tertiary); font-size: 12px; }
.detail-section dd { margin: 0; color: var(--text-color-primary); font-size: 14px; line-height: 1.55; overflow-wrap: anywhere; }
.pre-line { white-space: pre-line; }
.detail-section--warning { margin-top: 8px; padding: 14px; border: 1px solid color-mix(in srgb, var(--admin-danger) 30%, transparent); border-radius: 10px; background: var(--admin-danger-soft); }
@media (max-width: 640px) {
  .detail-section dl { grid-template-columns: 1fr; }
}
</style>
