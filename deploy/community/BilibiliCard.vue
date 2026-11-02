<template>
  <a class="bilibili-card" :href="video?.url || url" target="_blank" rel="noopener noreferrer" aria-label="在 B 站打开视频">
    <img v-if="video?.cover && !coverFailed" :src="video.cover" alt="" loading="lazy" referrerpolicy="no-referrer" @error="coverFailed = true" />
    <span v-else class="bilibili-card-placeholder" aria-hidden="true">▶</span>
    <span class="bilibili-card-copy">
      <span class="bilibili-card-source">BILIBILI · 视频</span>
      <strong>{{ video?.title || (loading ? '正在读取视频…' : 'B 站视频') }}</strong>
      <span class="bilibili-card-meta">{{ video?.author || '点击前往 B 站观看' }}</span>
    </span>
    <span class="bilibili-card-arrow" aria-hidden="true">↗</span>
  </a>
</template>
<script setup>
import { ref, watch } from 'vue'
const props = defineProps({url:{type:String,required:true}})
const video = ref(null), loading = ref(true), coverFailed = ref(false)
watch(() => props.url, async (url, previous, onCleanup) => {
  const controller = new AbortController()
  onCleanup(() => controller.abort())
  video.value = null; loading.value = true; coverFailed.value = false
  try {
    const response = await fetch('/api/bilibili/video?input=' + encodeURIComponent(url), {signal:controller.signal})
    const result = await response.json()
    if (response.ok && result.code === 200 && !controller.signal.aborted) video.value = result.data
  } catch { /* Keep a usable link when metadata is unavailable. */ }
  finally { if (!controller.signal.aborted) loading.value = false }
}, {immediate:true})
</script>
<style scoped>
.bilibili-card { display:flex; align-items:center; gap:14px; width:100%; box-sizing:border-box; margin:12px 0; padding:12px; border:1px solid var(--border-color-primary); border-radius:12px; background:var(--bg-color-secondary); color:var(--text-color-primary); text-decoration:none; white-space:normal; transition:border-color .2s; }
.bilibili-card:hover { border-color:var(--primary-color); }
.bilibili-card:focus-visible { outline:2px solid var(--primary-color); outline-offset:3px; }
.bilibili-card img,.bilibili-card-placeholder { width:112px; height:70px; flex-shrink:0; border-radius:8px; object-fit:cover; }
.bilibili-card-placeholder { display:grid; place-items:center; color:var(--primary-color); background:var(--bg-color-primary); font-size:24px; }
.bilibili-card-copy { display:flex; flex:1; min-width:0; flex-direction:column; gap:5px; }
.bilibili-card-source { font-size:10px; letter-spacing:.08em; color:var(--text-color-secondary); }
.bilibili-card strong { font-size:14px; line-height:1.5; display:-webkit-box; -webkit-box-orient:vertical; -webkit-line-clamp:2; overflow:hidden; overflow-wrap:anywhere; }
.bilibili-card-meta { font-size:12px; color:var(--text-color-secondary); }
.bilibili-card-arrow { flex-shrink:0; color:var(--text-color-secondary); }
@media(max-width:480px) { .bilibili-card { gap:10px; padding:10px; } .bilibili-card img,.bilibili-card-placeholder { width:88px; height:60px; } }
</style>
