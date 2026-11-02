// SPDX-License-Identifier: AGPL-3.0-or-later
export function videoInput(input) {
  if (typeof input !== 'string' || input.length > 1000) return null
  if (/^BV[0-9A-Za-z]{10}$/.test(input.trim())) return 'https://www.bilibili.com/video/' + input.trim() + '/'
  try {
    const u = new URL(input.trim())
    if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password || u.port) return null
    if (u.hostname === 'b23.tv' && /^\/[a-zA-Z0-9]{1,32}\/?$/.test(u.pathname)) return 'https://b23.tv' + u.pathname
    if (!['bilibili.com','www.bilibili.com','m.bilibili.com'].includes(u.hostname) || !/^\/video\/BV[0-9A-Za-z]{10}\/?$/.test(u.pathname)) return null
    const p = Number(u.searchParams.get('p') || 1)
    if (!Number.isSafeInteger(p) || p < 1 || p > 10000) return null
    return 'https://www.bilibili.com' + u.pathname.replace(/\/?$/, '/') + (p > 1 ? '?p=' + p : '')
  } catch { return null }
}

// Walk text nodes so attributes, @mentions and other HTML remain untouched.
export function videoMatches(content) {
  return [...content.matchAll(/https?:\/\/[^\s<>"'，。！？、（）【】]+/g)].flatMap(match => {
    const raw = match[0].replace(/[.,!?;:)\]]+$/, '')
    const url = videoInput(raw)
    return url ? [{raw,url,start:match.index,end:match.index+raw.length}] : []
  })
}

export function hasVideoLink(content) {
  return videoMatches(content).length > 0
}

export function videoSegments(html) {
  const root = document.createElement('div')
  root.innerHTML = html
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  const nodes = []; let node
  while ((node = walker.nextNode())) nodes.push(node)
  const urls = []
  for (const text of nodes) {
    if (text.parentElement.closest('a') || urls.length >= 3) continue
    const pattern = /https?:\/\/[^\s<>"'，。！？、（）【】]+/g
    const fragment = document.createDocumentFragment(); let cursor = 0
    for (const match of text.textContent.matchAll(pattern)) {
      const raw = match[0].replace(/[.,!?;:)\]]+$/, '')
      const url = videoInput(raw)
      if (!url || urls.length >= 3) continue
      fragment.append(document.createTextNode(text.textContent.slice(cursor, match.index)))
      const marker = document.createElement('niuren-bilibili-card')
      marker.setAttribute('data-index', String(urls.length)); urls.push(url)
      fragment.append(marker); cursor = match.index + raw.length
    }
    if (cursor) {
      fragment.append(document.createTextNode(text.textContent.slice(cursor)))
      text.replaceWith(fragment)
    }
  }
  return root.innerHTML.split(/<niuren-bilibili-card data-index="(\d+)"><\/niuren-bilibili-card>/g)
    .map((part,index) => index % 2 ? {url:urls[Number(part)]} : {html:part}).filter(part => part.url || part.html)
}
