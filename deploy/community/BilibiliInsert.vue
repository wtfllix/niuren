<template>
  <div class="bilibili-insert">
    <button type="button" class="bilibili-insert-toggle" :aria-expanded="expanded" @click="expanded = !expanded">＋ 添加 B 站视频</button>
    <div v-if="expanded" class="bilibili-insert-panel">
      <label for="bilibili-video-input">视频链接或 BV 号</label>
      <div class="bilibili-insert-row">
        <input id="bilibili-video-input" v-model="input" placeholder="https://www.bilibili.com/video/BV…" maxlength="1000" @keydown.enter.prevent="insert" />
        <button type="button" @click="insert">添加到正文</button>
      </div>
      <p :role="error ? 'alert' : undefined">{{ error || '添加后显示视频卡片，可替换链接或删除。支持 b23.tv 分享短链。' }}</p>
    </div>
  </div>
</template>
<script setup>
import { ref } from 'vue'
import { videoInput } from '@/utils/niuren-bilibili'
const props = defineProps({modelValue:{type:String,default:''}})
const emit = defineEmits(['insert'])
const expanded = ref(false), input = ref(''), error = ref('')
function insert() {
  error.value = ''
  const url = videoInput(input.value)
  if (!url) { error.value = '请填写有效的 B 站 BV 视频链接、BV 号或 b23.tv 短链'; return }
  const next = props.modelValue + (props.modelValue ? '\n' : '') + url + '\n'
  if (next.length > 2000) { error.value = '正文超过 2000 字，请先缩短内容'; return }
  emit('insert', url); input.value = ''; expanded.value = false
}
</script>
<style scoped>
.bilibili-insert { margin-top:10px; }
.bilibili-insert button { cursor:pointer; border:1px solid var(--border-color-primary); border-radius:8px; padding:8px 12px; color:var(--text-color-primary); background:var(--bg-color-secondary); font:inherit; font-size:13px; }
.bilibili-insert-toggle { color:var(--primary-color) !important; }
.bilibili-insert-panel { margin-top:10px; padding:12px; border:1px solid var(--border-color-primary); border-radius:10px; }
.bilibili-insert-panel label { display:block; margin-bottom:8px; font-size:13px; }
.bilibili-insert-row { display:flex; gap:8px; flex-wrap:wrap; }
.bilibili-insert-row input { flex:1; min-width:160px; padding:9px; border:1px solid var(--border-color-primary); border-radius:8px; background:var(--bg-color-primary); color:var(--text-color-primary); }
.bilibili-insert-panel p { margin:8px 0 0; color:var(--text-color-secondary); font-size:12px; line-height:1.6; }
.bilibili-insert-panel p[role=alert] { color:#c64747; }
</style>
