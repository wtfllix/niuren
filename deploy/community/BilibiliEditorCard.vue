<template>
  <span class="bilibili-editor-card">
    <BilibiliCard :url="url" />
    <span class="bilibili-editor-actions">
      <button type="button" @mousedown.prevent @click.stop="$emit('replace')">替换链接</button>
      <button type="button" @mousedown.prevent @click.stop="$emit('remove')">删除视频</button>
    </span>
  </span>
</template>
<script setup>
import BilibiliCard from './BilibiliCard.vue'
defineProps({url:{type:String,required:true}})
defineEmits(['replace','remove'])
</script>
<style scoped>
.bilibili-editor-card { display:block; white-space:normal; }
.bilibili-editor-card :deep(.bilibili-card) { margin:8px 0 0; }
.bilibili-editor-actions { display:flex; justify-content:flex-end; gap:14px; margin:6px 0 10px; }
.bilibili-editor-actions button { cursor:pointer; padding:4px 0; border:0; background:transparent; color:var(--text-color-secondary); font:inherit; font-size:12px; }
.bilibili-editor-actions button:hover { color:var(--primary-color); }
.bilibili-editor-actions button:focus-visible { outline:2px solid var(--primary-color); outline-offset:3px; }
</style>
