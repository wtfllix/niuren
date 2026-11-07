<!-- SPDX-License-Identifier: AGPL-3.0-or-later -->
<template>
  <Teleport to="body">
    <section v-if="visible && item" class="admin-post-preview" aria-label="帖子预览">
      <DetailCard :key="item.id" :item="item" :disable-auto-fetch="true" :read-only="true"
        :target-comment-id="targetCommentId" :highlight-words="highlightWords" @close="emit('update:visible',false)" />
      <div class="admin-post-preview__toolbar">
        <div class="admin-post-preview__context"><slot name="context" /></div>
        <div class="admin-post-preview__actions"><slot /><button v-if="!$slots.default" type="button" class="admin-btn" @click="emit('update:visible',false)">关闭预览</button></div>
      </div>
    </section>
  </Teleport>
</template>
<script setup>
import DetailCard from '@/components/DetailCard.vue'
defineProps({visible:Boolean,item:Object,targetCommentId:[String,Number],highlightWords:{type:Array,default:()=>[]}})
const emit=defineEmits(['update:visible'])
</script>
<style scoped>
.admin-post-preview :deep(.detail-card-overlay) { z-index:1450; padding-bottom:100px; }
.admin-post-preview :deep(.detail-card) { height:calc(90dvh - 80px); }
.admin-post-preview__toolbar { position:fixed; z-index:1451; bottom:12px; left:50%; transform:translateX(-50%); width:min(1100px,95vw); box-sizing:border-box; padding:12px 16px; border:1px solid var(--border-color-primary); border-radius:12px; background:var(--bg-color-primary); box-shadow:var(--admin-shadow); color:var(--text-color-primary); display:flex; align-items:center; justify-content:space-between; gap:12px; }
.admin-post-preview__context { min-width:0; font-size:13px; line-height:1.5; }
.admin-post-preview__actions { display:flex; align-items:center; flex-wrap:wrap; gap:8px; flex-shrink:0; }
/* Retain media navigation and comment expansion; disable public write actions. */
.admin-post-preview :deep(.author-avatar),.admin-post-preview :deep(.author-name),.admin-post-preview :deep(.comment-actions),.admin-post-preview :deep(.reply-actions),.admin-post-preview :deep(.reply-meta-reply),.admin-post-preview :deep(.comment-more-btn),.admin-post-preview :deep(.post-more-btn),.admin-post-preview :deep(.reply-more-btn),.admin-post-preview :deep(.comment-like-container),.admin-post-preview :deep(.reply-meta-like),.admin-post-preview :deep(.sort-menu) { pointer-events:none; }
@media(max-width:768px) {
  .admin-post-preview :deep(.detail-card-overlay) { bottom:112px; padding:0; }
  .admin-post-preview :deep(.detail-card) { height:100%; max-height:100%; }
  .admin-post-preview__toolbar { bottom:0; width:100%; border-radius:0; min-height:100px; max-height:112px; overflow:auto; padding-bottom:calc(12px + env(safe-area-inset-bottom,0px)); flex-wrap:wrap; }
}
</style>
