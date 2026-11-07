// SPDX-License-Identifier: AGPL-3.0-or-later
import {readFile,writeFile} from 'node:fs/promises'
import path from 'node:path'

// Preserve the public renderer and styles; only opt-in admin previews are read-only.
export async function applyAdminPreview(source) {
  const file=path.join(source,'vue3-project/src/components/DetailCard.vue')
  let text
  try {text=await readFile(file,'utf8')} catch(error) {if(error.code==='ENOENT')return;throw error}
  if(text.includes('readOnly: { type: Boolean, default: false }'))return
  function edit(before,after) {
    if(!text.includes(before))throw new Error('Admin preview patch anchor missing: '+before)
    text=text.replace(before,after)
  }
  edit('const props = defineProps({','const props = defineProps({\n  readOnly: { type: Boolean, default: false },')
  edit("const commentCount = computed(() => commentStore.getComments(props.item.id).total || 0)","const commentCount = computed(() => commentStore.getComments(props.item.id).total || (props.readOnly ? props.item.comment_count || 0 : 0))")
  edit('<div class="author-right-actions">','<div v-if="!props.readOnly" class="author-right-actions">')
  edit('<div class="footer-actions">',`<div v-if="props.readOnly" class="footer-actions preview-counts" aria-label="笔记统计">
            <span>浏览 {{ props.item.view_count || 0 }}</span><span>点赞 {{ props.item.like_count || 0 }}</span>
            <span>收藏 {{ props.item.collect_count || 0 }}</span><span>评论 {{ props.item.comment_count || 0 }}</span>
          </div>
          <div v-else class="footer-actions">`)
  edit('if (!props.disableAutoFetch) {','if (!props.readOnly && !props.disableAutoFetch) {')
  edit('if (userStore.isLoggedIn && !userStore.userInfo) {','if (!props.readOnly && userStore.isLoggedIn && !userStore.userInfo) {')
  // Child follow controls are absent; guard handlers so mouse/keyboard cannot mutate posts/comments.
  for(const name of ['fetchComments','loadMoreComments','setCommentSort','handleReport','handleDeleteComment','handleDeleteReply','handleDeleteConfirmed','performDeleteComment','performDeleteReply','handlePinComment','handleFollow','handleUnfollow','toggleLike','toggleCommentLike','toggleCollect','handleShare','handleReplyComment','handleSendComment','handlePasteImage','fetchPostDetail']) {
    const pattern=new RegExp('(const '+name+' = (?:async )?\\([^\\n]*?\\) => \\{)')
    if(!pattern.test(text))throw new Error('Admin preview handler missing: '+name)
    text=text.replace(pattern,'$1\n  if (props.readOnly) return\n')
  }
  edit('</style>',`.preview-counts { align-items:center; justify-content:space-around; gap:12px; color:var(--text-color-secondary); font-size:13px; }
</style>`)
  await writeFile(file,text)
}
