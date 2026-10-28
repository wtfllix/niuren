<!-- SPDX-License-Identifier: AGPL-3.0-or-later -->
<script setup>
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, RouterLink } from 'vue-router'
import request from '@/api/request.js'
import { useUserStore } from '@/stores/user'
import { useScrollLock } from '@/composables/useScrollLock'
import { civilityLead, civilitySummary } from '@/content/niuren-civility.js'

const route = useRoute()
const userStore = useUserStore()
const dialog = ref(null)
const accepted = ref(false)
const busy = ref(false)
const error = ref('')
const state = ref(null)
const { lock, unlock } = useScrollLock()
let generation = 0

function close() {
  dialog.value?.close()
  unlock()
}

async function check() {
  const current = ++generation
  if (!userStore.token || !userStore.userInfo?.id || route.path.startsWith('/admin') || route.path.startsWith('/civility')) {
    close()
    return
  }
  try {
    const profile = await request.get('/niuren/profile-setup')
    if (current !== generation || !profile.success || profile.data?.needsSetup) return
    const result = await request.get('/niuren/civility')
    if (current !== generation || !result.success || !result.data?.needsAck) return
    state.value = result.data
    accepted.value = false
    error.value = ''
    await nextTick()
    if (current === generation && !dialog.value.open) { dialog.value.showModal(); lock() }
  } catch { /* Community browsing must remain available if the notice service is down. */ }
}

async function acknowledge() {
  if (!accepted.value || busy.value) {
    error.value = '请先勾选确认已阅读。'
    return
  }
  busy.value = true
  error.value = ''
  try {
    const result = await request.post('/niuren/civility')
    if (!result.success) throw new Error(result.message || '确认未保存，请重试。')
    close()
  } catch (failure) {
    error.value = failure.message || '确认未保存，请重试。'
  } finally { busy.value = false }
}

function retryAfterProfile() { void check() }
watch([() => userStore.token, () => userStore.userInfo?.id, () => route.path], check, { immediate: true })
onMounted(() => window.addEventListener('niuren-profile-setup-complete', retryAfterProfile))
onBeforeUnmount(() => { generation++; window.removeEventListener('niuren-profile-setup-complete', retryAfterProfile); close() })
</script>

<template>
  <Teleport to="body">
    <dialog ref="dialog" class="niuren-civility-setup" aria-labelledby="niuren-civility-title" aria-describedby="niuren-civility-description" :aria-busy="busy" @cancel.prevent>
      <form @submit.prevent="acknowledge">
        <p class="welcome">欢迎来到牛棚社区</p>
        <h2 id="niuren-civility-title">牛棚文明须知</h2>
        <p id="niuren-civility-description" class="description">{{ civilityLead }}</p>
        <ul>
          <li v-for="item in civilitySummary" :key="item">{{ item }}</li>
        </ul>
        <RouterLink to="/civility" class="read-more" @click="close">查看完整文明须知</RouterLink>
        <label class="accept">
          <input v-model="accepted" type="checkbox" :disabled="busy" />
          <span>我已阅读并愿意遵守牛棚文明须知</span>
        </label>
        <p v-if="error" class="error" role="alert">{{ error }}</p>
        <button type="submit" class="continue" :disabled="!accepted || busy">{{ busy ? '正在保存…' : '确认并进入社区' }}</button>
      </form>
    </dialog>
  </Teleport>
</template>

<style scoped>
.niuren-civility-setup { box-sizing: border-box; width: min(520px, calc(100% - 32px)); max-height: calc(100dvh - 32px); overflow-y: auto; padding: 32px; border: 1px solid var(--border-color-primary); border-radius: 24px; background: var(--bg-color-primary); color: var(--text-color-primary); box-shadow: 0 20px 80px var(--shadow-color); }
.niuren-civility-setup::backdrop { background: var(--overlay-bg); }
.welcome { margin: 0 0 10px; color: var(--primary-color); font-size: 13px; font-weight: 600; }
h2 { margin: 0; font-size: 25px; line-height: 1.4; }
.description { margin: 14px 0 18px; color: var(--text-color-secondary); font-size: 14px; line-height: 1.8; }
ul { display: grid; gap: 10px; margin: 0; padding-left: 20px; color: var(--text-color-secondary); font-size: 14px; line-height: 1.75; }
.read-more { display: inline-block; margin-top: 18px; color: var(--primary-color); font-size: 14px; font-weight: 600; }
.accept { display: flex; align-items: flex-start; gap: 10px; margin: 22px 0 0; padding: 14px; border-radius: 12px; background: var(--bg-color-secondary); font-size: 14px; line-height: 1.6; cursor: pointer; }
.accept input { margin-top: 3px; accent-color: var(--primary-color); }
.error { color: var(--danger-color); font-size: 13px; line-height: 1.6; }
.continue { width: 100%; margin-top: 18px; padding: 12px; border: 0; border-radius: 24px; background: var(--primary-color); color: var(--button-text-color); font-size: 15px; font-weight: 600; cursor: pointer; }
.continue:disabled { opacity: .55; cursor: not-allowed; }
@media (max-width: 480px) { .niuren-civility-setup { padding: 24px 20px; } h2 { font-size: 22px; } }
</style>
