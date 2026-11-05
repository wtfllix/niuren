<!-- SPDX-License-Identifier: AGPL-3.0-or-later -->
<template>
  <div class="admin-more">
    <button ref="triggerRef" type="button" class="row-action row-action--more"
      :aria-label="label" :aria-expanded="open ? 'true' : 'false'" aria-haspopup="menu"
      :disabled="disabled" @click.stop="toggle" @keydown.down.prevent="openMenu(0)">
      <SvgIcon name="more" />
    </button>
    <Teleport to="body">
      <Transition name="admin-more-fade">
        <div v-if="open" ref="menuRef" class="admin-more__menu" :style="menuStyle" role="menu"
          :aria-label="label" @keydown="onKeydown" @click.stop>
          <button v-for="(item, index) in items" :key="item.key" type="button" role="menuitem"
            class="admin-more__item" :class="{ 'is-danger': item.danger, 'is-disabled': item.disabled }"
            :disabled="item.disabled" :tabindex="index === activeIndex ? 0 : -1"
            @click="select(item)">
            {{ item.label }}
          </button>
        </div>
      </Transition>
    </Teleport>
  </div>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import SvgIcon from '@/components/SvgIcon.vue'

const props = defineProps({
  items: { type: Array, default: () => [] },
  label: { type: String, default: '更多操作' },
  disabled: { type: Boolean, default: false }
})
const emit = defineEmits(['select'])
const triggerRef = ref(null)
const menuRef = ref(null)
const open = ref(false)
const activeIndex = ref(0)
const position = ref({ top: 0, left: 0 })

const menuStyle = computed(() => ({
  top: `${position.value.top}px`,
  left: `${position.value.left}px`
}))

function place() {
  if (!triggerRef.value) return
  const rect = triggerRef.value.getBoundingClientRect()
  const width = 168
  const estimatedHeight = Math.max(44, props.items.length * 40 + 8)
  const left = Math.min(Math.max(8, rect.right - width), window.innerWidth - width - 8)
  const top = rect.bottom + estimatedHeight > window.innerHeight - 8
    ? Math.max(8, rect.top - estimatedHeight - 4)
    : rect.bottom + 4
  position.value = { top, left }
}

function openMenu(index = 0) {
  if (!props.items.length || props.disabled) return
  place()
  open.value = true
  activeIndex.value = Math.min(Math.max(0, index), props.items.length - 1)
  nextTick(() => {
    const nodes = menuRef.value?.querySelectorAll('[role="menuitem"]')
    nodes?.[activeIndex.value]?.focus()
  })
}

function closeMenu(restore = true) {
  open.value = false
  if (restore) triggerRef.value?.focus()
}

function toggle() {
  if (open.value) closeMenu()
  else openMenu(0)
}

function select(item) {
  if (item.disabled) return
  closeMenu(false)
  emit('select', item.key)
}

function onKeydown(event) {
  if (event.key === 'Escape') { event.preventDefault(); closeMenu(); return }
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault()
    const step = event.key === 'ArrowDown' ? 1 : -1
    const nodes = [...(menuRef.value?.querySelectorAll('[role="menuitem"]') || [])]
    if (!nodes.length) return
    activeIndex.value = (activeIndex.value + step + nodes.length) % nodes.length
    nodes[activeIndex.value]?.focus()
  }
}

function onOutside(event) {
  if (!open.value) return
  if (menuRef.value?.contains(event.target) || triggerRef.value?.contains(event.target)) return
  closeMenu(false)
}

function onViewportChange() {
  if (open.value) place()
}

watch(open, value => {
  if (value) {
    document.addEventListener('mousedown', onOutside, true)
    window.addEventListener('resize', onViewportChange)
    window.addEventListener('scroll', onViewportChange, true)
  } else {
    document.removeEventListener('mousedown', onOutside, true)
    window.removeEventListener('resize', onViewportChange)
    window.removeEventListener('scroll', onViewportChange, true)
  }
})

onBeforeUnmount(() => {
  document.removeEventListener('mousedown', onOutside, true)
  window.removeEventListener('resize', onViewportChange)
  window.removeEventListener('scroll', onViewportChange, true)
})
</script>

<style scoped>
.admin-more { display: inline-flex; }
.row-action--more { width: 32px; min-width: 32px; padding: 0; justify-content: center; }
.row-action--more svg { width: 17px; height: 17px; }
.admin-more__menu {
  position: fixed;
  z-index: 1500;
  width: 168px;
  padding: 6px;
  border: 1px solid var(--border-color-primary);
  border-radius: 10px;
  background: var(--bg-color-primary);
  box-shadow: var(--admin-shadow);
}
.admin-more__item {
  display: block;
  width: 100%;
  padding: 9px 10px;
  border: 0;
  border-radius: 7px;
  background: transparent;
  color: var(--text-color-primary);
  font: inherit;
  font-size: 13px;
  text-align: left;
  cursor: pointer;
}
.admin-more__item:hover,
.admin-more__item:focus-visible { background: var(--bg-color-secondary); outline: none; }
.admin-more__item.is-danger { color: var(--admin-danger); }
.admin-more__item:disabled { opacity: .45; cursor: not-allowed; }
.admin-more-fade-enter-active,
.admin-more-fade-leave-active { transition: opacity .12s ease, transform .12s ease; }
.admin-more-fade-enter-from,
.admin-more-fade-leave-to { opacity: 0; transform: translateY(-4px); }
</style>
