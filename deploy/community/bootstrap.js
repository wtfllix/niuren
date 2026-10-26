// SPDX-License-Identifier: AGPL-3.0-or-later
// Runs before stores read localStorage. Admin authentication remains separate.
export async function bootstrapNiuren() {
  const url = new URL(window.location.href)
  if (url.searchParams.get('niuren') !== '1') return
  url.searchParams.delete('niuren')
  window.history.replaceState(null, '', url.pathname + url.search + url.hash)
  for (const key of ['token', 'refreshToken', 'userInfo']) localStorage.removeItem(key)
  const response = await fetch('/api/niuren/bootstrap', { credentials: 'same-origin', cache: 'no-store' })
  if (!response.ok) throw new Error('社区登录已过期，请返回主站重试。')
  const { token } = await response.json()
  localStorage.setItem('token', token)
}
