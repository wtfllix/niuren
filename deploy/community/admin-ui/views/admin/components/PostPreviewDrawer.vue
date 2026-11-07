<!-- SPDX-License-Identifier: AGPL-3.0-or-later -->
<template>
  <AdminDrawer v-if="visible && (loading || error)" :visible="visible" title="笔记预览" size="lg"
    @update:visible="emit('update:visible',$event)" @close="emit('update:visible',false)">
    <div v-if="loading" class="admin-loading" role="status">正在读取笔记…</div>
    <div v-else class="admin-alert admin-alert--error" role="alert"><span>{{error}}</span><button type="button" class="admin-btn" @click="load">重试</button></div>
  </AdminDrawer>
  <AdminPostPreview :visible="visible && !loading && !error" :item="post" :highlight-words="diagnosis?.words || []"
    @update:visible="emit('update:visible',$event)">
    <template #context>
      <span class="admin-status" :class="statusClass">{{statusText}}</span>
      <span v-if="post?.category"> · {{post.category}}</span>
      <span v-if="hasDiagnosis"> · 审核线索：{{listText(diagnosis.title || diagnosis.content || diagnosis.tags?.map(tag=>tag.name || tag))}}</span>
    </template>
    <slot name="footer" :post="post"><button type="button" class="admin-btn" @click="emit('update:visible',false)">关闭预览</button></slot>
  </AdminPostPreview>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import AdminDrawer from './AdminDrawer.vue'
import AdminPostPreview from './AdminPostPreview.vue'
import request from '@/api/request'

const props = defineProps({
  visible: { type: Boolean, default: false },
  postId: { type: [String, Number], default: null },
  diagnosis: { type: Object, default: null }
})
const emit = defineEmits(['update:visible', 'loaded'])
const post = ref(null)
const loading = ref(false)
const error = ref('')

const hasDiagnosis = computed(() => !!(props.diagnosis?.title || props.diagnosis?.content || props.diagnosis?.tags?.length))
const statusText = computed(() => ({ 0: '已发布', 1: '草稿', 2: '待审核', 3: '未过审' }[post.value?.status] || '未知状态'))
const statusClass = computed(() => {
  if (post.value?.status === 2) return 'admin-status--warning'
  if (post.value?.status === 3) return 'admin-status--danger'
  if (post.value?.status === 0) return 'admin-status--success'
  return 'admin-status--muted'
})

function listText(value) {
  return Array.isArray(value) ? value.join('、') : String(value)
}

let requestSequence=0
async function load() {
  const sequence=++requestSequence
  if (!props.postId) return
  loading.value = true
  error.value = ''
  try {
    const result = await request.get(`/admin/posts/${props.postId}`)
    if (!result?.success) throw new Error(result?.message || '读取笔记失败')
    if(sequence!==requestSequence || !props.visible)return
    post.value = result.data
    emit('loaded', result.data)
  } catch (failure) {
    if(sequence!==requestSequence || !props.visible)return
    error.value = failure?.message || '读取笔记失败，请重试'
    post.value = null
  } finally {
    if(sequence===requestSequence)loading.value = false
  }
}

watch(() => [props.visible, props.postId], ([visible]) => {
  post.value=null
  if (visible) load()
  else {requestSequence++;loading.value=false;error.value=''}
}, { immediate: true })
</script>
