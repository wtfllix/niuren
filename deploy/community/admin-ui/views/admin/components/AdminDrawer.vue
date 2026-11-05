<!-- SPDX-License-Identifier: AGPL-3.0-or-later -->
<template>
  <Teleport to="body">
    <Transition name="admin-drawer">
      <div v-if="visible" class="admin-drawer-overlay" :class="{ 'admin-drawer-overlay--modal': variant === 'modal' }" @mousedown.self="onOverlay">
        <aside ref="drawerRef" class="admin-drawer" :class="[`admin-drawer--${size}`]" role="dialog"
          aria-modal="true" :aria-labelledby="titleId" tabindex="-1" @keydown="onKeydown">
          <header class="admin-drawer__header">
            <div class="admin-drawer__heading">
              <h2 :id="titleId" class="admin-drawer__title">{{ title }}</h2>
              <p v-if="description" class="admin-drawer__description">{{ description }}</p>
            </div>
            <button type="button" class="admin-icon-btn" aria-label="关闭" :disabled="busy" @click="requestClose">
              <SvgIcon name="close" />
            </button>
          </header>
          <slot name="tabs" />
          <div class="admin-drawer__body">
            <slot />
          </div>
          <footer v-if="$slots.footer" class="admin-drawer__footer">
            <slot name="footer" />
          </footer>
        </aside>
      </div>
    </Transition>
  </Teleport>
</template>

<script setup>
import { nextTick, onBeforeUnmount, ref, watch } from 'vue'
import SvgIcon from '@/components/SvgIcon.vue'
import { lockAdminScroll, unlockAdminScroll } from '../composables/useAdminScrollLock'

const props = defineProps({
  visible: { type: Boolean, default: false },
  title: { type: String, default: '' },
  description: { type: String, default: '' },
  size: { type: String, default: 'md' },
  variant: { type: String, default: 'drawer' },
  busy: { type: Boolean, default: false },
  closeOnOverlay: { type: Boolean, default: true }
})
const emit = defineEmits(['update:visible', 'close', 'request-close'])
const drawerRef = ref(null)
const titleId = `admin-drawer-title-${Math.random().toString(36).slice(2)}`
let previousFocus = null
let locked = false

function focusables() {
  if (!drawerRef.value) return []
  return [...drawerRef.value.querySelectorAll('button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])')]
    .filter(el => el.offsetParent !== null)
}

watch(() => props.visible, value => {
  if (value) {
    previousFocus = document.activeElement
    if (!locked) { lockAdminScroll(); locked = true }
    nextTick(() => {
      const nodes = focusables()
      ;(nodes[0] || drawerRef.value)?.focus()
    })
  } else {
    if (locked) { unlockAdminScroll(); locked = false }
    if (previousFocus && document.contains(previousFocus)) previousFocus.focus?.()
    previousFocus = null
  }
})

function requestClose() {
  if (props.busy) return
  emit('request-close')
  emit('close')
  emit('update:visible', false)
}

function onOverlay() {
  if (props.closeOnOverlay && !props.busy) requestClose()
}

function onKeydown(event) {
  if (event.key === 'Escape') {
    if (props.closeOnOverlay && !props.busy) { event.preventDefault(); requestClose() }
    return
  }
  if (event.key !== 'Tab') return
  const nodes = focusables()
  if (!nodes.length) return
  const first = nodes[0]
  const last = nodes[nodes.length - 1]
  if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus() }
  else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus() }
}

onBeforeUnmount(() => {
  if (locked) { unlockAdminScroll(); locked = false }
})
</script>

<style scoped>
.admin-drawer-overlay {
  position: fixed;
  inset: 0;
  z-index: 1400;
  display: flex;
  justify-content: flex-end;
  background: rgba(18, 18, 18, 0.48);
}
.admin-drawer {
  display: flex;
  flex-direction: column;
  width: min(560px, 96vw);
  height: 100%;
  background: var(--bg-color-primary);
  border-left: 1px solid var(--border-color-primary);
  box-shadow: var(--admin-shadow);
  outline: none;
}
.admin-drawer--sm { width: min(440px, 96vw); }
.admin-drawer--lg { width: min(760px, 96vw); }
.admin-drawer-overlay--modal { align-items: center; justify-content: center; padding: 24px; }
.admin-drawer-overlay--modal .admin-drawer {
  width: min(860px, 100%);
  height: min(760px, 86dvh);
  border: 1px solid var(--border-color-primary);
  border-radius: 16px;
  overflow: hidden;
}
.admin-drawer__header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  padding: 22px 24px 16px;
  border-bottom: 1px solid var(--border-color-primary);
  flex-shrink: 0;
}
.admin-drawer__title { margin: 0; font-size: 20px; line-height: 1.35; color: var(--text-color-primary); }
.admin-drawer__description { margin: 6px 0 0; color: var(--admin-muted); font-size: 13px; line-height: 1.5; }
.admin-drawer__body { flex: 1; min-height: 0; overflow-y: auto; padding: 24px; }
.admin-drawer__footer {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
  padding: 16px 24px calc(16px + env(safe-area-inset-bottom, 0px));
  border-top: 1px solid var(--border-color-primary);
  background: var(--bg-color-primary);
  flex-shrink: 0;
}
.admin-drawer-enter-active,
.admin-drawer-leave-active { transition: opacity .18s ease; }
.admin-drawer-enter-from,
.admin-drawer-leave-to { opacity: 0; }
.admin-drawer-enter-active .admin-drawer,
.admin-drawer-leave-active .admin-drawer { transition: transform .22s ease; }
.admin-drawer-enter-from .admin-drawer,
.admin-drawer-leave-to .admin-drawer { transform: translateX(24px); }

@media (max-width: 640px) {
  .admin-drawer-overlay--modal { padding: 12px; }
  .admin-drawer-overlay--modal .admin-drawer { height: calc(100dvh - 24px); width: 100%; }
  .admin-drawer-overlay { align-items: stretch; }
  .admin-drawer,
  .admin-drawer--sm,
  .admin-drawer--lg { width: 100%; max-width: none; border-left: 0; }
  .admin-drawer__header { padding: 18px 16px 14px; }
  .admin-drawer__body { padding: 16px; }
  .admin-drawer__footer { padding: 12px 16px calc(12px + env(safe-area-inset-bottom, 0px)); }
}
</style>
