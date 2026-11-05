<template>
  <div class="admin-list-frame">
    <CrudTable ref="tableRef" title="管理员管理" entity-name="管理员" api-endpoint="/admin/admins"
      :columns="columns" :form-fields="formFields" :search-fields="searchFields" :custom-actions="customActions"
      state-key="/admin/admins">
      <template #cell-status="{ item }">
        <span class="admin-status admin-status--muted">{{ item.username?.startsWith('niu_sso_') ? '主站 SSO' : '密码账号' }}</span>
      </template>
    </CrudTable>

    <FormModal v-model:visible="resetVisible" title="重置管理员密码" :form-fields="resetFields"
      v-model:form-data="resetForm" confirm-text="重置密码" :loading="saving" :error="resetError"
      @submit="submitReset" @close="resetVisible = false" />
  </div>
</template>

<script setup>
import { ref } from 'vue'
import CrudTable from '@/views/admin/components/CrudTable.vue'
import FormModal from '@/views/admin/components/FormModal.vue'
import request from '@/api/request'
import messageManager from '@/utils/messageManager'

const tableRef = ref(null)
const resetVisible = ref(false)
const resetTarget = ref(null)
const resetForm = ref({ password: '' })
const resetError = ref('')
const saving = ref(false)

const columns = [
  { key: 'username', label: '账号', sortable: false },
  { key: 'status', label: '类型', type: 'slot', sortable: false },
  { key: 'created_at', label: '创建时间', type: 'date', sortable: true }
]

const formFields = [
  { key: 'username', label: '账号', type: 'text', required: true, placeholder: '请输入账号' },
  { key: 'password', label: '初始密码', type: 'password', required: true, placeholder: '请输入初始密码' }
]

const resetFields = [
  { key: 'password', label: '新密码', type: 'password', required: true, placeholder: '请输入新密码', minLength: 6 }
]

const searchFields = [
  { key: 'username', label: '账号', placeholder: '搜索账号' }
]

const customActions = [
  {
    key: 'reset', label: '重置密码',
    show: item => !item.username?.startsWith('niu_sso_'),
    run: item => openReset(item)
  },
  {
    key: 'delete', label: '删除', more: true, danger: true,
    show: item => !item.username?.startsWith('niu_sso_'),
    confirm: item => `确定要删除管理员「${item.username}」吗？此操作不可撤销。`,
    confirmText: '删除管理员',
    run: item => removeAdmin(item)
  }
]

function openReset(item) {
  resetTarget.value = item
  resetForm.value = { password: '' }
  resetError.value = ''
  resetVisible.value = true
}

async function submitReset(payload) {
  if (!resetTarget.value) return
  saving.value = true
  resetError.value = ''
  try {
    const result = await request.put(`/admin/admins/${encodeURIComponent(resetTarget.value.username)}`, {
      password: payload.password
    })
    if (!result?.success) throw new Error(result?.message || '重置失败')
    messageManager.success('密码已重置')
    resetVisible.value = false
    await tableRef.value?.refreshData()
  } catch (error) {
    resetError.value = error?.message || '重置失败，请稍后重试'
  } finally {
    saving.value = false
  }
}

async function removeAdmin(item) {
  const result = await request.delete(`/admin/admins/${encodeURIComponent(item.username)}`)
  if (!result?.success) throw new Error(result?.message || '删除失败')
  messageManager.success('管理员已删除')
  await tableRef.value?.refreshData()
}
</script>
