<template><span v-if="Number(official)===1" class="official-bot-badge"><svg viewBox="0 0 20 20" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M10 2v3M7 2h6M4 7h12v10H4zM1 10h3m12 0h3M7 11h1m4 0h1M7 14h6" /></svg><span>官方机器人</span></span></template>
<script setup>
defineProps({official:{type:[Boolean,Number,String],default:false}})
</script>
<style scoped>
.official-bot-badge{display:inline-flex;align-items:center;gap:3px;margin-left:4px;font-size:10px;font-weight:500;line-height:1.6;white-space:nowrap;color:var(--primary-color);background:var(--bg-color-secondary);border:1px solid var(--border-color-primary);border-radius:4px;padding:1px 4px;vertical-align:middle;flex-shrink:0}
</style>
