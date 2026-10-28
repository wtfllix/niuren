<!-- SPDX-License-Identifier: AGPL-3.0-or-later -->
<script setup>
import { ref, watch, nextTick, onBeforeUnmount } from 'vue'
import { useRoute } from 'vue-router'
import { useUserStore } from '@/stores/user'
import request from '@/api/request.js'
import { userApi, uploadApi } from '@/api/index.js'
import defaultAvatar from '@/assets/imgs/avatar.png'
import { useScrollLock } from '@/composables/useScrollLock'

const route = useRoute()
const userStore = useUserStore()
const dialog = ref(null)
const nickname = ref('')
const avatar = ref('')
const selectedFile = ref(null)
const uploadedAvatar = ref('')
const busy = ref(false)
const error = ref('')
const { lock, unlock } = useScrollLock()
let previewUrl = ''

function clearPreview() {
  if (previewUrl) URL.revokeObjectURL(previewUrl)
  previewUrl = ''
}
function close() {
  dialog.value?.close()
  unlock()
  clearPreview()
}

watch([() => userStore.token, () => userStore.userInfo?.id, () => route.path.startsWith('/admin')], async ([token, id, admin], _, onCleanup) => {
  let active = true
  onCleanup(() => { active = false; close() })
  if (!token || !id || admin) return
  try {
    const result = await request.get('/niuren/profile-setup')
    if (!active || !result.success || !result.data?.needsSetup) return
    nickname.value = userStore.userInfo.nickname || ''
    avatar.value = userStore.userInfo.avatar || ''
    selectedFile.value = null
    uploadedAvatar.value = ''
    error.value = ''
    await nextTick()
    if (active) { dialog.value.showModal(); lock() }
  } catch { /* An unavailable setup service must not interrupt community browsing. */ }
}, { immediate: true })

function chooseAvatar(event) {
  const file = event.target.files?.[0]
  event.target.value = ''
  if (!file) return
  if (!['image/jpeg', 'image/png', 'image/gif', 'image/webp'].includes(file.type) || !file.size || file.size > 10 * 1024 * 1024) {
    error.value = '请选择不超过 10 MB 的 JPG、PNG、GIF 或 WebP 图片。'
    return
  }
  clearPreview()
  selectedFile.value = file
  uploadedAvatar.value = ''
  previewUrl = URL.createObjectURL(file)
  avatar.value = previewUrl
  error.value = ''
}

async function finish(save) {
  if (busy.value) return
  const user = userStore.userInfo
  const token = userStore.token
  const current = () => user && userStore.userInfo?.id === user.id && userStore.token === token
  if (!current()) return
  if (save && !nickname.value.trim()) { error.value = '请填写社区昵称。'; return }
  busy.value = true
  error.value = ''
  try {
    if (save) {
      let image = uploadedAvatar.value || user.avatar || ''
      if (selectedFile.value) {
        const uploaded = await uploadApi.uploadImage(selectedFile.value)
        if (!uploaded.success || !uploaded.data?.url) throw new Error(uploaded.message || '头像上传失败，请重试。')
        image = uploaded.data.url
        // Keep a successful upload for retries rather than uploading it again.
        selectedFile.value = null
        uploadedAvatar.value = image
        if (!current()) return
      }
      if (!current()) return
      const updated = await userApi.updateUserInfo(user.user_id, { nickname: nickname.value.trim(), avatar: image })
      if (!updated.success) throw new Error(updated.message || '资料保存失败，请重试。')
      if (!current()) return
      userStore.updateUserInfo(updated.data)
    }
    if (!current()) return
    const completed = await request.post('/niuren/profile-setup')
    if (!completed.success) throw new Error(completed.message || '设置未保存，请重试。')
    if (current()) {
      close()
      window.dispatchEvent(new Event('niuren-profile-setup-complete'))
    }
  } catch (failure) {
    if (current()) error.value = failure.message || '暂时无法保存，请重试。'
  } finally { busy.value = false }
}

onBeforeUnmount(close)
</script>

<template>
  <Teleport to="body">
    <dialog ref="dialog" class="niuren-profile-setup" aria-labelledby="niuren-profile-title" aria-describedby="niuren-profile-description" :aria-busy="busy" @cancel.prevent="finish(false)">
      <form @submit.prevent="finish(true)">
        <p class="welcome">欢迎来到牛棚社区</p>
        <h2 id="niuren-profile-title">认识一下社区里的你</h2>
        <p id="niuren-profile-description" class="description">社区头像和昵称独立使用，不影响主站资料。</p>
        <div class="avatar-field">
          <img :src="avatar || defaultAvatar" alt="社区头像预览" @error="event => { event.target.src = defaultAvatar }" />
          <div>
            <label class="upload-label">选择头像<input type="file" aria-label="选择社区头像" accept="image/jpeg,image/png,image/gif,image/webp" :disabled="busy" @change="chooseAvatar" /></label>
            <small>可先用默认头像，图片不超过 10 MB</small>
          </div>
        </div>
        <label class="nickname-label" for="niuren-community-nickname">社区昵称</label>
        <input id="niuren-community-nickname" v-model="nickname" class="nickname-input" type="text" maxlength="100" required autofocus autocomplete="nickname" :disabled="busy" />
        <p class="hint">先用这个昵称也可以，以后可在个人资料中修改。</p>
        <p v-if="error" class="error" role="alert">{{ error }}</p>
        <div class="actions">
          <button type="button" class="skip" :disabled="busy" @click="finish(false)">稍后设置</button>
          <button type="submit" class="save" :disabled="busy">{{ busy ? '正在保存…' : '保存并进入' }}</button>
        </div>
      </form>
    </dialog>
  </Teleport>
</template>

<style scoped>
.niuren-profile-setup { box-sizing: border-box; width: min(460px, calc(100% - 32px)); max-height: calc(100dvh - 32px); overflow-y: auto; padding: 32px; border: 1px solid var(--border-color-primary); border-radius: 24px; background: var(--bg-color-primary); color: var(--text-color-primary); box-shadow: 0 20px 80px var(--shadow-color); }
.niuren-profile-setup::backdrop { background: var(--overlay-bg); }
.welcome { margin: 0 0 10px; color: var(--primary-color); font-size: 13px; font-weight: 600; }
h2 { margin: 0; font-size: 24px; line-height: 1.4; }
.description, .hint { color: var(--text-color-secondary); font-size: 13px; line-height: 1.7; }
.description { margin: 12px 0 24px; }
.avatar-field { display: flex; align-items: center; gap: 16px; margin-bottom: 24px; }
.avatar-field img { width: 72px; height: 72px; border-radius: 50%; object-fit: cover; background: var(--bg-color-secondary); }
.upload-label { display: inline-block; position: relative; padding: 9px 14px; border: 1px solid var(--border-color-primary); border-radius: 20px; font-size: 14px; cursor: pointer; }
.upload-label:focus-within { outline: 2px solid var(--primary-color); outline-offset: 3px; }
.upload-label input { position: absolute; inset: 0; width: 100%; opacity: 0; cursor: pointer; }
small { display: block; margin-top: 8px; color: var(--text-color-tertiary); font-size: 12px; line-height: 1.6; }
.nickname-label { display: block; margin-bottom: 9px; font-size: 14px; font-weight: 600; }
.nickname-input { box-sizing: border-box; width: 100%; padding: 12px 14px; border: 1px solid var(--border-color-primary); border-radius: 12px; font-size: 16px; background: var(--bg-color-secondary); color: inherit; }
.nickname-input:focus { outline: 2px solid var(--primary-color); outline-offset: 2px; }
.hint { margin: 10px 0 0; }
.error { color: var(--danger-color); font-size: 13px; line-height: 1.6; margin: 12px 0 0; }
.actions { display: flex; gap: 12px; margin-top: 28px; }
.actions button { flex: 1; padding: 12px 8px; border-radius: 24px; font-size: 14px; font-weight: 600; cursor: pointer; }
.skip { background: var(--bg-color-primary); color: var(--text-color-secondary); border: 1px solid var(--border-color-primary); }
.save { background: var(--primary-color); color: var(--button-text-color); border: 1px solid transparent; }
button:disabled { opacity: .6; cursor: wait; }
@media (max-width: 480px) { .niuren-profile-setup { padding: 24px; } h2 { font-size: 22px; } }
</style>
