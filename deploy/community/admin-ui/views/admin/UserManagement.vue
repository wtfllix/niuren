<template>
  <div class="admin-list-frame">
    <CrudTable ref="tableRef" title="用户管理" entity-name="用户" api-endpoint="/admin/users" :columns="columns"
      :form-fields="formFields" :search-fields="searchFields" default-sort-field="id" default-sort-order="asc"
      :custom-actions="customActions" state-key="/admin/users" form-modal-size="lg" form-modal-tabs :form-columns="2"
      :create-defaults="{ is_active: true, verified: 0, interests: [] }"
      @custom-action="handleCustomAction">
      <template #cell-status="{ item }">
        <span class="admin-status" :class="statusClass(item)">{{ statusLabel(item) }}</span>
      </template>
    </CrudTable>

    <UserDetailDrawer v-model:visible="drawerVisible" :user-id="selectedUserId" @edit="openEdit"
      @ban="openBan" @unban="unban" />

    <FormModal v-model:visible="banModalVisible" title="封禁用户" :form-fields="banFormFields"
      v-model:form-data="banFormData" confirm-text="确认封禁" :loading="saving" :error="banError"
      @submit="submitBan" @close="banModalVisible = false" />
  </div>
</template>

<script setup>
import { computed, ref } from 'vue'
import CrudTable from '@/views/admin/components/CrudTable.vue'
import FormModal from '@/views/admin/components/FormModal.vue'
import UserDetailDrawer from '@/views/admin/components/UserDetailDrawer.vue'
import request from '@/api/request'
import messageManager from '@/utils/messageManager'
import { useConfirm } from './composables/useConfirm'

const { showConfirm } = useConfirm()
const tableRef = ref(null)
const drawerVisible = ref(false)
const selectedUserId = ref(null)
const banModalVisible = ref(false)
const banTarget = ref(null)
const banFormData = ref({ reason: '', duration: 'permanent' })
const banError = ref('')
const saving = ref(false)

const columns = [
  { key: 'id', label: 'ID', sortable: true, width: '74px' },
  { key: 'user_id', label: '小牛书号', type: 'user-link', sortable: false },
  { key: 'nickname', label: '昵称', sortable: false },
  { key: 'avatar', label: '头像', type: 'image', sortable: false, width: '64px' },
  { key: 'status', label: '账号状态', type: 'slot', sortable: false },
  { key: 'fans_count', label: '粉丝', sortable: true, width: '82px' },
  { key: 'like_count', label: '获赞', sortable: true, width: '82px' },
  { key: 'created_at', label: '注册时间', type: 'date', sortable: true }
]

const searchFields = [
  { key: 'user_id', label: '小牛书号', placeholder: '搜索小牛书号' },
  { key: 'nickname', label: '昵称', placeholder: '搜索昵称' },
  { key: 'location', label: '属地', placeholder: '搜索属地' },
  {
    key: 'ban_status', label: '封禁状态', type: 'select', placeholder: '全部状态',
    options: [{ value: '', label: '全部状态' }, { value: 'normal', label: '正常' }, { value: 'banned', label: '封禁' }]
  }
]

const formFields = [
  {
    key: 'user_id', label: '小牛书号', type: 'text', required: true, placeholder: '请输入小牛书号',
    maxlength: 15, group: '账号与状态', span: 1,
    description: '登录与内容归属使用的稳定标识；修改前请确认不会与现有账号冲突。'
  },
  {
    key: 'is_active', label: '登录状态', type: 'switch', checkboxLabel: '账号可登录',
    group: '账号与状态', span: 1
  },
  {
    key: 'verified', label: '认证类型', type: 'radio', inline: true, group: '账号与状态', span: 2,
    options: [{ value: 0, label: '无认证' }, { value: 1, label: '官方认证' }, { value: 2, label: '个人认证' }]
  },
  {
    key: 'nickname', label: '昵称', type: 'text', required: true, placeholder: '请输入昵称',
    maxlength: 10, group: '公开资料', span: 1
  },
  {
    key: 'avatar', label: '头像', type: 'avatar-upload', placeholder: '上传头像',
    group: '公开资料', span: 1
  },
  {
    key: 'avatar', label: '头像地址（可选）', type: 'text', placeholder: '也可以直接填写图片 URL',
    group: '公开资料', span: 1,
    description: '仅在需要引用外部图片时使用；上传头像会覆盖此地址。'
  },
  {
    key: 'location', label: '属地', type: 'text', placeholder: '例如：上海',
    group: '公开资料', span: 1
  },
  {
    key: 'gender', label: '性别', type: 'select', group: '公开资料', span: 1,
    options: [{ value: '', label: '未设置' }, { value: '男', label: '男' }, { value: '女', label: '女' }]
  },
  {
    key: 'bio', label: '个人简介', type: 'plain-textarea', placeholder: '请输入个人简介', rows: 4,
    group: '公开资料', span: 2
  },
  {
    key: 'zodiac_sign', label: '星座', type: 'select', group: '扩展资料', section: '基础资料', span: 1,
    options: [{ value: '', label: '未设置' }, ...['白羊座', '金牛座', '双子座', '巨蟹座', '狮子座', '处女座', '天秤座', '天蝎座', '射手座', '摩羯座', '水瓶座', '双鱼座'].map(value => ({ value, label: value }))]
  },
  {
    key: 'education', label: '学历', type: 'select', group: '扩展资料', section: '基础资料', span: 1,
    options: [{ value: '', label: '未设置' }, { value: '高中及以下', label: '高中及以下' }, { value: '大专', label: '大专' }, { value: '本科', label: '本科' }, { value: '硕士', label: '硕士' }, { value: '博士', label: '博士' }]
  },
  {
    key: 'mbti', label: 'MBTI', type: 'mbti-picker', group: '扩展资料', section: '基础资料', span: 2,
    dimensions: [
      { key: 'mbti_1', label: '外向/内向', options: [{ value: 'E', label: 'E' }, { value: 'I', label: 'I' }] },
      { key: 'mbti_2', label: '感觉/直觉', options: [{ value: 'S', label: 'S' }, { value: 'N', label: 'N' }] },
      { key: 'mbti_3', label: '思考/情感', options: [{ value: 'T', label: 'T' }, { value: 'F', label: 'F' }] },
      { key: 'mbti_4', label: '判断/知觉', options: [{ value: 'J', label: 'J' }, { value: 'P', label: 'P' }] }
    ]
  },
  {
    key: 'major', label: '专业', type: 'text', placeholder: '请输入专业',
    group: '扩展资料', section: '基础资料', span: 1
  },
  {
    key: 'interests', label: '兴趣爱好', type: 'interest-input', placeholder: '输入后点添加',
    group: '扩展资料', section: '兴趣与补充', span: 2
  }
]

const banFormFields = [
  { key: 'reason', label: '封禁原因', type: 'plain-textarea', placeholder: '请说明封禁原因', required: true, rows: 4 },
  {
    key: 'duration', label: '封禁时长', type: 'select', required: true,
    options: [
      { value: '1h', label: '1 小时' }, { value: '1d', label: '1 天' }, { value: '7d', label: '7 天' },
      { value: '30d', label: '30 天' }, { value: '1y', label: '1 年' }, { value: 'permanent', label: '永久封禁' }
    ]
  }
]

const customActions = [
  { key: 'view', label: '查看', run: item => openDetail(item) },
  { key: 'edit', label: '编辑', run: item => tableRef.value?.openEdit(item) },
  { key: 'ban', label: item => isBanned(item) ? '解封' : '封禁', run: item => toggleBan(item) },
  {
    key: 'delete', label: '删除', more: true, danger: true,
    confirm: item => `确定要删除用户「${item.nickname || item.user_id}」吗？该用户的关联内容会按现有规则处理，此操作不可撤销。`,
    confirmText: '删除用户',
    run: item => deleteUser(item)
  }
]

function isBanned(item) {
  return item && [0, 3].includes(Number(item.ban_status))
}

function statusLabel(item) {
  if (isBanned(item)) return item.ban_status === 3 ? '永久封禁' : '封禁中'
  return item.is_active ? '正常' : '停用'
}

function statusClass(item) {
  if (isBanned(item)) return 'admin-status--danger'
  return item.is_active ? 'admin-status--success' : 'admin-status--muted'
}

function openDetail(item) {
  selectedUserId.value = item.id
  drawerVisible.value = true
}

function openEdit(item) {
  drawerVisible.value = false
  tableRef.value?.openEdit(item)
}

function openBan(item) {
  drawerVisible.value = false
  banTarget.value = item
  banFormData.value = { reason: '', duration: 'permanent' }
  banError.value = ''
  banModalVisible.value = true
}

async function toggleBan(item) {
  if (isBanned(item)) return unban(item)
  openBan(item)
}

async function unban(item) {
  try {
    await showConfirm({
      title: '解封用户',
      message: `确定要解封「${item.nickname || item.user_id}」吗？\n\n当前状态：${item.ban_status_display || '封禁中'}\n原因：${item.ban_reason || '未记录'}`,
      confirmText: '确认解封'
    })
    const result = await request.post(`/admin/users/${item.id}/unban`)
    if (!result?.success) throw new Error(result?.message || '解封失败')
    messageManager.success('用户已解封')
    drawerVisible.value = false
    await tableRef.value?.refreshData()
  } catch (error) {
    if (error !== false && error !== undefined) messageManager.error(error?.message || '解封失败')
  }
}

function calculateBanEndTime(duration) {
  if (!duration || duration === 'permanent') return null
  const end = new Date()
  if (duration === '1h') end.setHours(end.getHours() + 1)
  else if (duration === '1d') end.setDate(end.getDate() + 1)
  else if (duration === '7d') end.setDate(end.getDate() + 7)
  else if (duration === '30d') end.setDate(end.getDate() + 30)
  else if (duration === '1y') end.setFullYear(end.getFullYear() + 1)
  else return null
  const pad = value => String(value).padStart(2, '0')
  return `${end.getFullYear()}-${pad(end.getMonth() + 1)}-${pad(end.getDate())} ${pad(end.getHours())}:${pad(end.getMinutes())}:${pad(end.getSeconds())}`
}

async function submitBan(payload) {
  if (!banTarget.value) return
  saving.value = true
  banError.value = ''
  try {
    const result = await request.post(`/admin/users/${banTarget.value.id}/ban`, {
      reason: payload.reason,
      end_time: calculateBanEndTime(payload.duration)
    })
    if (!result?.success) throw new Error(result?.message || '封禁失败')
    messageManager.success('用户已封禁')
    banModalVisible.value = false
    await tableRef.value?.refreshData()
  } catch (error) {
    banError.value = error?.message || '封禁失败，请稍后重试'
  } finally {
    saving.value = false
  }
}

async function deleteUser(item) {
  const result = await request.delete(`/admin/users/${item.id}`)
  if (!result?.success) throw new Error(result?.message || '删除失败')
  messageManager.success('用户已删除')
  drawerVisible.value = false
  await tableRef.value?.refreshData()
}

async function handleCustomAction() {
  // Actions are handled by their run callbacks; kept for compatibility with older slots.
}
</script>

<style scoped>
:deep(.status-text) { font-weight: 600; }
</style>
