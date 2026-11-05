// SPDX-License-Identifier: AGPL-3.0-or-later
const KEY = 'niuren-feed-history-v1'
const DAY = 86400000
function load() {
  try {
    const value = JSON.parse(localStorage.getItem(KEY) || '{}')
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {}
  } catch { return {} }
}
function entries(value, ttl) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return []
  return Object.entries(value).filter(([id, time]) => /^[1-9]\d{0,14}$/.test(id) && Number.isFinite(time) && time <= Date.now() && Date.now() - time < ttl)
    .sort((a,b) => b[1] - a[1]).slice(0,300)
}
export function feedHistory() {
  const value = load()
  return { read: entries(value.read, 7 * DAY).map(([id]) => id).join(','), shown: entries(value.shown, 30 * 60000).map(([id]) => id).join(',') }
}
export function rememberFeed(id, kind = 'shown') {
  if (!/^[1-9]\d{0,14}$/.test(String(id))) return
  const value = load()
  const clean = { read: Object.fromEntries(entries(value.read, 7 * DAY)), shown: Object.fromEntries(entries(value.shown, 30 * 60000)) }
  clean[kind === 'read' ? 'read' : 'shown'][id] = Date.now()
  try { localStorage.setItem(KEY, JSON.stringify(clean)) } catch { /* Browsing works when storage is unavailable. */ }
}
// Count visible cards, not cards that were only downloaded below the fold.
export const feedImpression = {
  mounted(el, binding) {
    if (!binding.value || typeof IntersectionObserver === 'undefined') return
    el.__feedObserver = new IntersectionObserver(items => {
      if (items.some(item => item.isIntersecting && item.intersectionRatio >= 0.5)) {
        rememberFeed(binding.value)
        el.__feedObserver.disconnect()
      }
    }, { threshold: 0.5 })
    el.__feedObserver.observe(el)
  },
  updated(el, binding) {
    if (binding.value === binding.oldValue) return
    el.__feedObserver?.disconnect()
    feedImpression.mounted(el, binding)
  },
  unmounted(el) { el.__feedObserver?.disconnect() }
}
