<template>
  <div class="admin-list-frame">
    <CrudTable ref="tableRef" title="认证管理" entity-name="认证申请" api-endpoint="/admin/audit"
      :columns="columns" :form-fields="[]" :search-fields="searchFields" :custom-actions="customActions"
      state-key="/admin/audit">
      <template #cell-status="{ item }">
        <span class="admin-status" :class="statusClass(item.status)">{{ statusText(item.status) }}</span>
      </template>
    </CrudTable>

    <AdminDrawer v-model:visible="drawerVisible" title="认证申请审核" :description="selected ? `申请 #${selected.id}` : ''"
      size="md" :busy="processing" :close-on-overlay="false" @update:visible="drawerVisible = $event" @close="drawerVisible = false">
      <div v-if="loading" class="admin-loading" role="status"><span>正在读取认证材料…</span></div>
      <div v-else-if="loadError" class="admin-alert admin-alert--error" role="alert">
        <span>{{ loadError }}</span>
        <button type="button" class="admin-btn admin-btn--sm" @click="loadDetail">重试</button>
      </div>
      <div v-else-if="selected" class="verification-detail">
        <div class="verification-head">
          <span class="admin-status" :class="statusClass(selected.status)">{{ statusText(selected.status) }}</span>
          <span class="admin-muted">{{ selected.type === 1 ? '官方认证' : '个人认证' }} · {{ formatDate(selected.created_at) }}</span>
        </div>
        <dl>
          <div><dt>申请人</dt><dd>{{ selected.nickname || '—' }}（{{ selected.user_display_id || '—' }}）</dd></div>
          <div><dt>{{ selected.type === 1 ? '机构/企业名称' : '真实姓名' }}</dt><dd>{{ selected.real_name || '—' }}</dd></div>
          <div><dt>{{ selected.type === 1 ? '统一社会信用代码' : '身份证号' }}</dt><dd>{{ revealed ? (selected.id_card || '—') : maskId(selected.id_card) }}</dd></div>
          <div v-if="selected.type === 1"><dt>联系人</dt><dd>{{ selected.contact_name || '—' }}</dd></div>
          <div v-if="selected.type === 1"><dt>联系电话</dt><dd>{{ revealed ? (selected.contact_phone || '—') : maskPhone(selected.contact_phone) }}</dd></div>
          <div v-else><dt>职业/身份</dt><dd>{{ selected.title || '—' }}</dd></div>
          <div class="wide"><dt>认证理由</dt><dd class="pre-line">{{ selected.description || '—' }}</dd></div>
        </dl>
        <div v-if="selected.status === 0" class="verification-actions">
          <button type="button" class="admin-btn admin-btn--sm" @click="revealed = !revealed">
            {{ revealed ? '隐藏敏感信息' : '显示完整信息' }}
          </button>
          <label class="admin-field">
            <span class="admin-label">审核备注（选填）</span>
            <textarea v-model="remark" class="admin-input" rows="3" maxlength="255" placeholder="记录审核依据" />
          </label>
          <p v-if="processError" class="admin-alert admin-alert--error" role="alert">{{ processError }}</p>
        </div>
      </div>
      <template #footer>
        <button type="button" class="admin-btn" :disabled="processing" @click="drawerVisible = false">关闭</button>
        <button v-if="selected?.status === 0" type="button" class="admin-btn admin-btn--danger" :disabled="processing"
          @click="decide('reject')">
          {{ processing && verdict === 'reject' ? '处理中…' : '拒绝申请' }}
        </button>
        <button v-if="selected?.status === 0" type="button" class="admin-btn admin-btn--primary" :disabled="processing"
          @click="decide('approve')">
          {{ processing && verdict === 'approve' ? '处理中…' : '通过认证' }}
        </button>
      </template>
    </AdminDrawer>
  </div>
</template>

<script setup>
import { ref } from 'vue'
import CrudTable from './components/CrudTable.vue'
import AdminDrawer from './components/AdminDrawer.vue'
import request from '@/api/request'
import messageManager from '@/utils/messageManager'

const tableRef = ref(null)
const drawerVisible = ref(false)
const selected = ref(null)
const loading = ref(false)
const loadError = ref('')
const revealed = ref(false)
const remark = ref('')
const processError = ref('')
const processing = ref(false)
const verdict = ref('')

const columns = [
  { key: 'id', label: 'ID', sortable: true, width: '76px' },
  { key: 'user_display_id', label: '用户', type: 'user-link', sortable: false },
  { key: 'nickname', label: '昵称', sortable: false },
  { key: 'type', label: '类型', type: 'mapped', map: { 1: '官方认证', 2: '个人认证' }, sortable: false, width: '96px' },
  { key: 'status', label: '审核状态', type: 'slot', sortable: false, width: '96px' },
  { key: 'created_at', label: '申请时间', type: 'date', sortable: true }
]

const searchFields = [
  { key: 'user_display_id', label: '用户', placeholder: '搜索用户小牛书号' },
  {
    key: 'type', label: '认证类型', type: 'select', placeholder: '全部类型',
    options: [{ value: '', label: '全部类型' }, { value: '1', label: '官方认证' }, { value: '2', label: '个人认证' }]
  },
  {
    key: 'status', label: '审核状态', type: 'select', placeholder: '全部状态',
    options: [{ value: '', label: '全部状态' }, { value: '0', label: '待审核' }, { value: '1', label: '已通过' }, { value: '2', label: '已拒绝' }]
  }
]

const customActions = [
  { key: 'review', label: item => item.status === 0 ? '审核' : '查看', run: item => openDrawer(item) },
  {
    key: 'delete', label: '删除', more: true, danger: true,
    confirm: item => `确定要删除「${item.nickname || item.user_id}」的认证申请吗？此操作不可撤销。`,
    confirmText: '删除申请',
    run: item => removeItem(item)
  }
]

const statusText = status => ({ 0: '待审核', 1: '已通过', 2: '已拒绝' }[status] || '未知')
const statusClass = status => status === 0 ? 'admin-status--warning' : (status === 1 ? 'admin-status--success' : 'admin-status--danger')

function formatDate(value) {
  if (!value) return '—'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString('zh-CN')
}

function maskId(value) {
  if (!value) return '—'
  const text = String(value)
  if (text.length <= 8) return `${text.slice(0, 2)}****`
  return `${text.slice(0, 4)}${'*'.repeat(Math.max(4, text.length - 8))}${text.slice(-4)}`
}

function maskPhone(value) {
  if (!value) return '—'
  const text = String(value)
  if (text.length < 7) return '****'
  return `${text.slice(0, 3)}****${text.slice(-4)}`
}

function openDrawer(item) {
  selected.value = { ...item }
  drawerVisible.value = true
  revealed.value = false
  remark.value = ''
  processError.value = ''
  loadDetail()
}

async function loadDetail() {
  if (!selected.value?.id) return
  loading.value = true
  loadError.value = ''
  try {
    const result = await request.get(`/admin/audit/${selected.value.id}`)
    if (!result?.success) throw new Error(result?.message || '读取认证材料失败')
    selected.value = result.data
  } catch (error) {
    loadError.value = error?.message || '读取认证材料失败'
  } finally {
    loading.value = false
  }
}

async function decide(action) {
  if (!selected.value || processing.value) return
  if (action === 'reject' && !remark.value.trim()) {
    processError.value = '拒绝申请时请填写审核备注，说明原因。'
    return
  }
  verdict.value = action
  processing.value = true
  processError.value = ''
  try {
    const result = await request.put(`/admin/audit/${selected.value.id}/${action}`, { remark: remark.value })
    if (!result?.success) throw new Error(result?.message || '操作失败')
    messageManager.success(action === 'approve' ? '认证已通过' : '认证申请已拒绝')
    drawerVisible.value = false
    await tableRef.value?.refreshData()
  } catch (error) {
    processError.value = error?.message || '操作失败，请稍后重试'
  } finally {
    processing.value = false
    verdict.value = ''
  }
}

async function removeItem(item) {
  const result = await request.delete(`/admin/audit/${item.id}`)
  if (!result?.success) throw new Error(result?.message || '删除失败')
  messageManager.success('认证申请已删除')
  drawerVisible.value = false
  await tableRef.value?.refreshData()
}
</script>

<style scoped>
.verification-detail { display: grid; gap: 18px; }
.verification-head { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; }
.verification-detail dl { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px 16px; margin: 0; }
.verification-detail dl .wide { grid-column: 1 / -1; }
.verification-detail dt { color: var(--text-color-tertiary); font-size: 12px; margin-bottom: 2px; }
.verification-detail dd { margin: 0; font-size: 14px; line-height: 1.55; overflow-wrap: anywhere; }
.pre-line { white-space: pre-line; }
.verification-actions { display: grid; gap: 10px; padding-top: 8px; border-top: 1px solid var(--border-color-primary); }
@media (max-width: 640px) {
  .verification-detail dl { grid-template-columns: 1fr; }
}
</style>
