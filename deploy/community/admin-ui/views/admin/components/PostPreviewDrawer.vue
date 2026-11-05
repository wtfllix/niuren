<!-- SPDX-License-Identifier: AGPL-3.0-or-later -->
<template>
  <AdminDrawer :visible="visible" :title="post?.title || '笔记预览'" :description="post ? `作者 ${post.nickname || post.user_display_id || '—'} · ${formatDate(post.created_at)}` : '正在读取笔记内容'"
    size="lg" @update:visible="emit('update:visible', $event)" @close="emit('update:visible', false)">
    <div v-if="loading" class="admin-loading" role="status">
      <span class="admin-skeleton-line" style="width: 66%" />
      <span class="admin-skeleton-line" style="width: 92%" />
      <span>正在读取笔记…</span>
    </div>
    <div v-else-if="error" class="admin-alert admin-alert--error" role="alert">
      <span>{{ error }}</span>
      <button type="button" class="admin-btn admin-btn--sm" @click="load">重试</button>
    </div>
    <article v-else-if="post" class="post-preview">
      <div class="post-preview__meta">
        <span class="admin-status" :class="statusClass">{{ statusText }}</span>
        <span v-if="post.category" class="admin-status admin-status--muted">{{ post.category }}</span>
        <span class="admin-muted">{{ post.type === 2 ? '视频笔记' : '图文笔记' }}</span>
      </div>

      <div v-if="diagnosis && hasDiagnosis" class="post-preview__diagnosis">
        <strong>审核线索</strong>
        <span v-if="diagnosis.title">标题命中：{{ listText(diagnosis.title) }}</span>
        <span v-if="diagnosis.content">内容命中：{{ listText(diagnosis.content) }}</span>
        <span v-if="diagnosis.tags?.length">标签命中：{{ diagnosis.tags.map(tag => tag.name || tag).join('、') }}</span>
      </div>

      <div v-if="post.type === 2 && post.video_url" class="post-preview__video">
        <video :src="post.video_url" :poster="post.cover_url || post.images?.[0]" controls preload="metadata" />
      </div>

      <ContentRenderer v-if="post.content" :content="post.content" :highlight-words="diagnosis?.words || []" />

      <div v-if="post.images?.length" class="post-preview__images">
        <a v-for="(image, index) in post.images" :key="index" :href="image" target="_blank" rel="noopener noreferrer">
          <img :src="image" :alt="`笔记图片 ${index + 1}`" loading="lazy" />
        </a>
      </div>

      <dl class="post-preview__stats">
        <div><dt>浏览</dt><dd>{{ post.view_count ?? 0 }}</dd></div>
        <div><dt>点赞</dt><dd>{{ post.like_count ?? 0 }}</dd></div>
        <div><dt>收藏</dt><dd>{{ post.collect_count ?? 0 }}</dd></div>
        <div><dt>评论</dt><dd>{{ post.comment_count ?? 0 }}</dd></div>
      </dl>
    </article>

    <template #footer>
      <slot name="footer" :post="post" />
    </template>
  </AdminDrawer>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import AdminDrawer from './AdminDrawer.vue'
import ContentRenderer from '@/components/ContentRenderer.vue'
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

function formatDate(value) {
  if (!value) return '—'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString('zh-CN')
}

async function load() {
  if (!props.postId) return
  loading.value = true
  error.value = ''
  try {
    const result = await request.get(`/admin/posts/${props.postId}`)
    if (!result?.success) throw new Error(result?.message || '读取笔记失败')
    post.value = result.data
    emit('loaded', result.data)
  } catch (failure) {
    error.value = failure?.message || '读取笔记失败，请重试'
    post.value = null
  } finally {
    loading.value = false
  }
}

watch(() => [props.visible, props.postId], ([visible]) => {
  if (visible) load()
}, { immediate: true })
</script>

<style scoped>
.post-preview { display: grid; gap: 18px; }
.post-preview__meta { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
.post-preview__diagnosis {
  display: grid;
  gap: 4px;
  padding: 12px 14px;
  border: 1px solid color-mix(in srgb, var(--admin-warning) 32%, transparent);
  border-radius: 10px;
  background: var(--admin-warning-soft);
  color: var(--admin-warning);
  font-size: 13px;
  line-height: 1.5;
}
.post-preview__video video { width: 100%; max-height: 420px; border-radius: 10px; background: #000; }
.post-preview__images { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
.post-preview__images a { display: block; border-radius: 8px; overflow: hidden; background: var(--bg-color-secondary); }
.post-preview__images img { display: block; width: 100%; aspect-ratio: 1; object-fit: cover; }
.post-preview__stats { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; margin: 0; padding-top: 16px; border-top: 1px solid var(--border-color-primary); }
.post-preview__stats div { padding: 10px; border-radius: 8px; background: var(--bg-color-secondary); }
.post-preview__stats dt { color: var(--admin-muted); font-size: 12px; }
.post-preview__stats dd { margin: 4px 0 0; font-size: 17px; font-weight: 650; color: var(--text-color-primary); }
@media (max-width: 640px) {
  .post-preview__images { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .post-preview__stats { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
</style>
