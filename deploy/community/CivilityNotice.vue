<!-- SPDX-License-Identifier: AGPL-3.0-or-later -->
<script setup>
import { ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import request from '@/api/request.js'
import { useUserStore } from '@/stores/user'
import { civilityLead, civilitySections, civilityUpdatedAt } from '@/content/niuren-civility.js'

const router = useRouter()
const userStore = useUserStore()
const state = ref(null)
const accepted = ref(false)
const busy = ref(false)
const error = ref('')

async function load() {
  if (!userStore.token) { state.value = null; return }
  try {
    const result = await request.get('/niuren/civility')
    if (result.success) state.value = result.data
  } catch { state.value = null }
}

async function acknowledge() {
  if (!accepted.value || busy.value || !state.value?.needsAck) return
  busy.value = true
  error.value = ''
  try {
    const result = await request.post('/niuren/civility')
    if (!result.success) throw new Error(result.message || '确认未保存，请重试。')
    state.value = result.data
  } catch (failure) {
    error.value = failure.message || '确认未保存，请重试。'
  } finally {
    busy.value = false
  }
}

function backToCommunity() {
  if (router.options.history.state.back) router.back()
  else router.push('/explore')
}

watch(() => userStore.token, load, { immediate: true })
</script>

<template>
  <main class="civility-page">
    <header class="civility-hero">
      <p class="eyebrow">三千牛棚社区</p>
      <h1>牛棚文明须知</h1>
      <p class="lead">{{ civilityLead }}</p>
      <p class="updated">当前版本更新于 {{ civilityUpdatedAt }}</p>
    </header>

    <div class="civility-principles" aria-label="文明须知摘要">
      <p v-for="item in civilitySummary" :key="item">{{ item }}</p>
    </div>

    <article class="civility-sections">
      <section v-for="(section, index) in civilitySections" :key="section.title">
        <span aria-hidden="true">{{ String(index + 1).padStart(2, '0') }}</span>
        <div>
          <h2>{{ section.title }}</h2>
          <p v-for="paragraph in section.paragraphs" :key="paragraph">{{ paragraph }}</p>
        </div>
      </section>
    </article>

    <section class="acknowledgement" aria-live="polite">
      <template v-if="userStore.isLoggedIn && state?.needsAck">
        <h2>确认已阅读</h2>
        <label>
          <input v-model="accepted" type="checkbox" :disabled="busy" />
          <span>我已阅读并愿意遵守牛棚文明须知</span>
        </label>
        <p v-if="error" class="error" role="alert">{{ error }}</p>
        <button type="button" :disabled="!accepted || busy" @click="acknowledge">
          {{ busy ? '正在保存…' : '确认并继续' }}
        </button>
      </template>
      <p v-else-if="state && !state.needsAck" class="confirmed">你已确认当前版本的牛棚文明须知。</p>
      <p v-else-if="!userStore.isLoggedIn" class="confirmed">登录社区后可以记录本须知的已读状态。</p>
      <button type="button" class="back" @click="backToCommunity">返回社区</button>
    </section>
  </main>
</template>

<style scoped>
.civility-page { width: min(820px, calc(100% - 40px)); margin: 104px auto 120px; color: var(--text-color-primary); }
.civility-hero { padding: 32px; border: 1px solid var(--border-color-primary); border-radius: 24px; background: var(--bg-color-secondary); }
.eyebrow, .updated { margin: 0; color: var(--text-color-tertiary); font-size: 13px; }
.civility-hero h1 { margin: 8px 0 16px; font-size: clamp(30px, 6vw, 46px); line-height: 1.2; }
.lead { margin: 0; font-size: 17px; line-height: 1.9; }
.updated { margin-top: 18px; }
.civility-principles { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; margin: 24px 0 36px; }
.civility-principles p { margin: 0; padding: 16px 18px; border-radius: 16px; background: var(--primary-color); color: var(--button-text-color); line-height: 1.75; }
.civility-sections section { display: grid; grid-template-columns: 44px minmax(0, 1fr); gap: 16px; padding: 24px 0; border-bottom: 1px solid var(--border-color-primary); }
.civility-sections section > span { color: var(--primary-color); font: 600 13px ui-monospace, SFMono-Regular, Consolas, monospace; }
.civility-sections h2, .acknowledgement h2 { margin: 0 0 12px; font-size: 21px; }
.civility-sections p { margin: 0 0 10px; color: var(--text-color-secondary); line-height: 1.9; }
.acknowledgement { margin-top: 36px; padding: 24px; border-radius: 20px; background: var(--bg-color-secondary); }
.acknowledgement label { display: flex; align-items: flex-start; gap: 10px; margin: 16px 0; line-height: 1.6; cursor: pointer; }
.acknowledgement input { margin-top: 4px; accent-color: var(--primary-color); }
.acknowledgement button { padding: 11px 20px; border: 1px solid transparent; border-radius: 22px; background: var(--primary-color); color: var(--button-text-color); font-weight: 600; cursor: pointer; }
.acknowledgement button:disabled { opacity: .55; cursor: not-allowed; }
.acknowledgement .back { margin-left: 8px; border-color: var(--border-color-primary); background: transparent; color: var(--text-color-secondary); }
.confirmed { margin: 0 0 18px; color: var(--text-color-secondary); line-height: 1.7; }
.error { color: var(--danger-color); }
@media (max-width: 640px) {
  .civility-page { width: min(100% - 24px, 820px); margin: 88px auto 104px; }
  .civility-hero { padding: 24px 20px; border-radius: 18px; }
  .civility-principles { grid-template-columns: 1fr; }
  .civility-sections section { grid-template-columns: 32px minmax(0, 1fr); gap: 10px; }
  .acknowledgement .back { margin: 12px 0 0; }
}
</style>
