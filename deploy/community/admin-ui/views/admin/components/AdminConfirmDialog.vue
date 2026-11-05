<!-- SPDX-License-Identifier: AGPL-3.0-or-later -->
<template>
  <Teleport to="body">
    <Transition name="admin-dialog">
      <div v-if="visible" class="admin-dialog-overlay" @mousedown.self="onOverlay">
        <section ref="dialogRef" class="admin-dialog" role="alertdialog" aria-modal="true" tabindex="-1"
          :aria-labelledby="titleId" :aria-describedby="messageId" @keydown="onKeydown">
          <header class="admin-dialog__header">
            <div>
              <h2 :id="titleId" class="admin-dialog__title">{{ title }}</h2>
            </div>
            <button type="button" class="admin-icon-btn" aria-label="关闭对话框" :disabled="loading" @click="cancel">
              <SvgIcon name="close" />
            </button>
          </header>
          <div class="admin-dialog__body">
            <p :id="messageId" class="admin-dialog__message">{{ message }}</p>
            <slot />
          </div>
          <footer class="admin-dialog__footer">
            <button v-if="showCancel" type="button" class="admin-btn" :disabled="loading" @click="cancel">
              {{ cancelText }}
            </button>
            <button ref="confirmRef" type="button" class="admin-btn"
              :class="danger ? 'admin-btn--danger' : 'admin-btn--primary'" :disabled="loading" @click="confirm">
              <span v-if="loading" class="admin-spinner" aria-hidden="true"></span>
              {{ loading ? loadingText : confirmText }}
            </button>
          </footer>
        </section>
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
  title: { type: String, default: '确认操作' },
  message: { type: String, required: true },
  confirmText: { type: String, default: '确认' },
  cancelText: { type: String, default: '取消' },
  loadingText: { type: String, default: '处理中…' },
  loading: { type: Boolean, default: false },
  danger: { type: Boolean, default: false },
  showCancel: { type: Boolean, default: true }
})

const emit = defineEmits(['confirm', 'cancel', 'update:visible'])
const dialogRef = ref(null)
const confirmRef = ref(null)
const titleId = `admin-dialog-title-${Math.random().toString(36).slice(2)}`
const messageId = `admin-dialog-message-${Math.random().toString(36).slice(2)}`
let previousFocus = null
let locked = false

function focusables() {
  if (!dialogRef.value) return []
  return [...dialogRef.value.querySelectorAll('button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])')]
    .filter(el => el.offsetParent !== null)
}

function open() {
  previousFocus = document.activeElement
  if (!locked) { lockAdminScroll(); locked = true }
  nextTick(() => {
    if (props.danger) {
      const safe = dialogRef.value?.querySelector('.admin-btn:not(.admin-btn--danger)')
      ;(safe || dialogRef.value)?.focus?.()
    } else {
      dialogRef.value?.focus?.()
    }
  })
}

function close() {
  if (locked) { unlockAdminScroll(); locked = false }
  if (previousFocus && document.contains(previousFocus)) previousFocus.focus?.()
  previousFocus = null
}

watch(() => props.visible, value => {
  if (value) open()
  else close()
})

function onKeydown(event) {
  if (event.key === 'Escape' && !props.loading) { event.preventDefault(); cancel(); return }
  if (event.key !== 'Tab') return
  const nodes = focusables()
  if (!nodes.length) return
  const first = nodes[0]
  const last = nodes[nodes.length - 1]
  if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus() }
  else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus() }
}

function onOverlay() {
  if (!props.loading) cancel()
}

function confirm() {
  if (props.loading) return
  emit('confirm')
  emit('update:visible', false)
}

function cancel() {
  if (props.loading) return
  emit('cancel')
  emit('update:visible', false)
}

onBeforeUnmount(() => {
  if (locked) { unlockAdminScroll(); locked = false }
})
</script>

<style scoped>
.admin-dialog-overlay {
  position: fixed;
  inset: 0;
  z-index: 1600;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px;
  background: rgba(18, 18, 18, 0.52);
}

.admin-dialog {
  width: min(420px, 100%);
  max-height: min(86vh, 720px);
  display: flex;
  flex-direction: column;
  background: var(--bg-color-primary);
  border: 1px solid var(--border-color-primary);
  border-radius: 14px;
  box-shadow: var(--admin-shadow);
  overflow: hidden;
}

.admin-dialog:focus { outline: none; }

.admin-dialog__header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  padding: 20px 20px 14px;
}

.admin-dialog__title {
  margin: 0;
  font-size: 18px;
  line-height: 1.35;
  color: var(--text-color-primary);
}

.admin-dialog__body {
  padding: 0 20px 8px;
  overflow-y: auto;
  color: var(--text-color-primary);
  font-size: 14px;
  line-height: 1.65;
}

.admin-dialog__message {
  margin: 0;
  white-space: pre-line;
}

.admin-dialog__footer {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
  padding: 16px 20px 20px;
}

.admin-spinner {
  width: 13px;
  height: 13px;
  border: 2px solid currentColor;
  border-right-color: transparent;
  border-radius: 50%;
  animation: admin-spin .7s linear infinite;
}

@keyframes admin-spin { to { transform: rotate(360deg); } }

.admin-dialog-enter-active,
.admin-dialog-leave-active { transition: opacity .18s ease; }
.admin-dialog-enter-from,
.admin-dialog-leave-to { opacity: 0; }

@media (max-width: 600px) {
  .admin-dialog-overlay { align-items: flex-end; padding: 0; }
  .admin-dialog { width: 100%; max-height: 90dvh; border-radius: 16px 16px 0 0; }
}
</style>
