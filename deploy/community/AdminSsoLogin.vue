<!-- SPDX-License-Identifier: AGPL-3.0-or-later -->
<script setup>
import { ref, onMounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useAdminStore } from '@/stores/admin'
import { useMediaQuery } from '@vueuse/core'

const props = defineProps({ variant: { type: String, default: 'desktop' } })
const mobile = useMediaQuery('(max-width: 900px)')
const route = useRoute()
const router = useRouter()
const store = useAdminStore()
const busy = ref(false)
const error = ref('')

function start() {
  sessionStorage.setItem('niuren-admin-return', '1')
  window.location.assign('/api/niuren/start')
}
async function enter(retryLogin = true) {
  if (busy.value) return
  const token = localStorage.getItem('token')
  if (!token) { start(); return }
  busy.value = true
  error.value = ''
  try {
    // Explicitly use the ordinary community token, even on an /admin page.
    const response = await fetch('/api/niuren/admin-session', { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: '{}', credentials: 'same-origin', cache: 'no-store', redirect: 'error' })
    if (response.status === 401) {
      localStorage.removeItem('token')
      localStorage.removeItem('userInfo')
      if (retryLogin) { start(); return }
      throw new Error('主站登录验证已失效，请重新点击登录。')
    }
    const result = await response.json()
    if (!response.ok || result.code !== 200) throw new Error(result.message || '无法验证社区管理权限。')
    const data = result.data
    if (!data?.admin?.id || typeof data.tokens?.access_token !== 'string') throw new Error('管理登录未完成，请重试。')
    store.admin = data.admin
    store.token = data.tokens.access_token
    store.refreshToken = ''
    localStorage.setItem('admin_token', data.tokens.access_token)
    localStorage.setItem('admin_info', JSON.stringify(data.admin))
    localStorage.removeItem('admin_refresh_token')
    await router.replace('/admin/monitor')
  } catch (failure) { error.value = failure.message || '暂时无法进入管理后台。' }
  finally { busy.value = false }
}
onMounted(() => {
  if ((props.variant === 'mobile') !== mobile.value) return
  if (route.query.niurenAdmin === '1') {
    // Remove the one-time auto-entry intent to avoid login loops on reload.
    const query = { ...route.query }
    delete query.niurenAdmin
    void router.replace({ path: route.path, query })
    void enter(false)
  }
})
</script>

<template>
  <section v-if="(variant === 'mobile') === mobile" class="admin-sso-login">
    <button type="button" :disabled="busy" @click="enter()">{{ busy ? '正在验证管理权限…' : '使用主站账号进入管理后台' }}</button>
    <p>仅向已授权的主站账号开放。</p>
    <p v-if="error" class="error" role="alert">{{ error }}</p>
  </section>
</template>

<style scoped>
.admin-sso-login { margin: 18px 0 24px; }
button { width: 100%; padding: 12px 16px; border: 0; border-radius: 12px; background: var(--primary-color); color: var(--button-text-color); font: inherit; font-weight: 600; cursor: pointer; }
button:disabled { opacity: .6; cursor: wait; }
p { margin: 8px 0 0; font-size: 12px; line-height: 1.6; color: var(--text-color-secondary); }
.error { color: var(--danger-color); }
</style>
