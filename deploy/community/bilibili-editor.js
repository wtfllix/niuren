// SPDX-License-Identifier: AGPL-3.0-or-later
import { h, render } from 'vue'
import BilibiliEditorCard from '@/components/BilibiliEditorCard.vue'
import { videoInput, videoMatches } from './niuren-bilibili'

// Cards are atomic editing decorations. Their source URL is the only persisted content.
export function createVideoEditor({root, beforeChange, onChange, onReplace}) {
  const mounted = new Set()
  function cleanup() {
    for (const host of mounted) if (!root().contains(host)) {
      render(null,host); mounted.delete(host)
    }
  }
  function card(raw) {
    const host = document.createElement('span')
    host.className = 'bilibili-editor-embed'
    host.contentEditable = 'false'
    host.setAttribute('data-bilibili-url',raw)
    render(h(BilibiliEditorCard, {url:videoInput(raw),onRemove:()=>remove(host),onReplace:()=>onReplace(host)}),host)
    mounted.add(host)
    return host
  }
  function hydrate() {
    if (!root()) return
    cleanup()
    // Keep a collapsed caret stable when a pasted URL becomes an atomic card.
    const selection = window.getSelection()
    let bookmark
    if (document.activeElement === root() && selection.isCollapsed && selection.rangeCount && root().contains(selection.anchorNode)) {
      bookmark = document.createElement('span')
      bookmark.setAttribute('data-cursor-marker','true')
      selection.getRangeAt(0).insertNode(bookmark)
    }
    const walker = document.createTreeWalker(root(),NodeFilter.SHOW_TEXT)
    const nodes = []; let node
    while ((node=walker.nextNode())) nodes.push(node)
    let count = root().querySelectorAll('[data-bilibili-url]').length
    for (const text of nodes) {
      if (count>=3 || text.parentElement.closest('a,[contenteditable="false"],[data-cursor-marker]')) continue
      const matches = videoMatches(text.textContent)
      if (!matches.length) continue
      const fragment = document.createDocumentFragment(); let cursor=0
      for (const match of matches) {
        if (count>=3) break
        fragment.append(document.createTextNode(text.textContent.slice(cursor,match.start)),card(match.raw))
        cursor=match.end; count++
      }
      fragment.append(document.createTextNode(text.textContent.slice(cursor)))
      text.replaceWith(fragment)
    }
    if (bookmark) {
      const range = document.createRange()
      range.setStartBefore(bookmark); range.collapse(true)
      selection.removeAllRanges(); selection.addRange(range); bookmark.remove()
    }
  }
  function remove(host) {
    if (!root()?.contains(host)) return
    beforeChange(); host.remove(); cleanup(); onChange()
  }
  function replace(host,url) {
    if (!root()?.contains(host) || !videoInput(url)) return false
    beforeChange(); host.replaceWith(card(url)); cleanup(); onChange(); return true
  }
  function dispose() { for (const host of mounted) render(null,host); mounted.clear() }
  return {hydrate,replace,dispose}
}
