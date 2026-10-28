<template>
  <div class="machine-status" role="status">
    <span>{{ label }}</span>
    <small v-if="reason">{{ reason }}</small>
    <small v-for="(check, index) in risks" :key="index">
      {{ check.key.startsWith('image-') ? '图片 ' + (Number(check.key.slice(6)) + 1) : '文字' }}：
      {{ check.labels.map(item => item.description || item.label).join('、') }}
    </small>
    <button type="button" @click="load">刷新结果</button>
  </div>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { apiConfig } from '@/config/api'
const props = defineProps({ postId: { type: [String, Number], required: true } })
const data = ref(null)
const failed = ref(false)
const labels = { disabled: '机审未启用', manual: '等待人工审核', pending: '等待机审', processing: '机审中',
  retry: '接口暂不可用，等待重试', review: '等待人工审核', approved: '机审通过，已发布',
  human_approved: '人工通过，已发布', superseded: '已修改或已转人工处理' }
const reasons = { clean: '全部检测无风险', risk_detected: '检测到疑似风险，请人工确认',
  unsupported_video: '视频需人工审核', unsupported_inline_media: '正文内嵌媒体需人工审核',
  manual_size_limit: '内容较多，需人工审核', unsupported_or_changed_image: '图片格式或文件状态需人工确认',
  provider_unavailable: '检测服务暂不可用', retry_exhausted: '重试未完成，请人工审核', content_or_policy_changed: '内容或审核规则已变更' }
const label = computed(() => failed.value ? '机审结果读取失败' : labels[data.value?.state] || '正在读取机审结果')
const reason = computed(() => reasons[data.value?.result?.reason] || '')
const risks = computed(() => (data.value?.result?.checks || []).filter(check => check.riskLevel !== 'none'))
let generation = 0
async function load() {
  const current = ++generation
  try {
    const token = localStorage.getItem('admin_token')
    const response = await fetch(`${apiConfig.baseURL}/admin/niuren-moderation/${props.postId}`, {
      headers: { Authorization: `Bearer ${token || ''}` }, cache: 'no-store'
    })
    const result = await response.json()
    if (!response.ok || result.code !== 200) throw new Error('unavailable')
    if (current === generation) { data.value = result.data; failed.value = false }
  } catch { if (current === generation) failed.value = true }
}
watch(() => props.postId, () => { data.value = null; void load() }, { immediate: true })
</script>

<style scoped>
.machine-status { display: grid; gap: 4px; min-width: 140px; max-width: 280px; white-space: normal; }
.machine-status small { color: var(--text-color-secondary); line-height: 1.5; }
.machine-status button { justify-self: start; color: var(--text-color-secondary); background: transparent; border: 1px solid var(--border-color); border-radius: 6px; padding: 3px 8px; cursor: pointer; }
</style>
