<template>
  <div class="admin-list-frame">
    <CrudTable ref="tableRef" title="举报管理" entity-name="举报" api-endpoint="/admin/reports"
      :columns="columns" :form-fields="[]" :search-fields="searchFields" :custom-actions="customActions"
      :default-search-params="{ status: '0' }" :show-create-button="false" state-key="/admin/reports"
      @close-filter="emit('closeFilter')">
      <template #cell-target_id="{ item }">
        <button type="button" class="cell-link" @click="jumpToTarget(item)"
          :aria-label="item.target_type === 1 ? '打开被举报笔记' : '打开被举报评论所在笔记'">
          {{ item.target_id }}
        </button>
      </template>
      <template #cell-status="{ item }">
        <span class="admin-status" :class="statusClass(item.status)">{{ statusText(item.status) }}</span>
      </template>
      <template #cell-target_summary="{ item }">
        <button type="button" class="content-preview" @click="openDrawer(item)">
          <span>{{ item.target_summary || '内容已删除或不可见' }}</span>
        </button>
      </template>
    </CrudTable>

    <AdminDrawer v-model:visible="drawerVisible" title="处理举报" :description="selected ? `工单 #${selected.id} · ${selected.target_type === 1 ? '笔记' : '评论'}` : ''"
      size="md" :busy="processing" :close-on-overlay="false" @update:visible="drawerVisible = $event" @close="drawerVisible = false">
      <div v-if="selected" class="report-detail">
        <div class="report-meta">
          <span class="admin-status" :class="statusClass(selected.status)">{{ statusText(selected.status) }}</span>
          <span class="admin-muted">举报人：{{ selected.reporter_nickname || selected.reporter_display_id || '—' }}</span>
          <span class="admin-muted">{{ formatDate(selected.created_at) }}</span>
        </div>

        <section class="report-section">
          <h3>被举报内容</h3>
          <p class="report-target">{{ selected.target_summary || '内容已删除或不可见' }}</p>
          <button type="button" class="admin-btn admin-btn--sm" @click="jumpToTarget(selected)">
            打开原内容
          </button>
        </section>

        <section class="report-section">
          <h3>举报信息</h3>
          <dl>
            <div><dt>原因</dt><dd>{{ selected.reason || '—' }}</dd></div>
            <div class="wide"><dt>补充说明</dt><dd class="pre-line">{{ selected.detail || '—' }}</dd></div>
            <div v-if="selected.handle_note"><dt>已有处理备注</dt><dd class="pre-line">{{ selected.handle_note }}</dd></div>
          </dl>
        </section>

        <section v-if="selected.status === 0" class="report-section">
          <label class="admin-field">
            <span class="admin-label">处理备注（选填）</span>
            <textarea v-model="processNote" class="admin-input" rows="4" maxlength="255"
              placeholder="记录判定依据，便于后续复核" />
          </label>
          <p class="admin-helper">{{ processNote.length }}/255</p>
          <p v-if="processError" class="admin-alert admin-alert--error" role="alert">{{ processError }}</p>
        </section>
        <p v-else class="admin-alert admin-alert--info">该工单已处理，不能再次判定。</p>
      </div>

      <template #footer>
        <button type="button" class="admin-btn" :disabled="processing" @click="drawerVisible = false">取消</button>
        <button v-if="selected?.status === 0" type="button" class="admin-btn" :disabled="processing"
          @click="submit('clean')">
          {{ processing && verdict === 'clean' ? '处理中…' : '确认不违规' }}
        </button>
        <button v-if="selected?.status === 0" type="button" class="admin-btn admin-btn--danger" :disabled="processing"
          @click="submit('violation')">
          {{ processing && verdict === 'violation' ? '处理中…' : '确认违规' }}
        </button>
      </template>
    </AdminDrawer>
  </div>
</template>

<script setup>
import { ref } from 'vue'
import CrudTable from './components/CrudTable.vue'
import AdminDrawer from './components/AdminDrawer.vue'
import { adminApi } from '@/api'
import messageManager from '@/utils/messageManager'

const emit = defineEmits(['closeFilter', 'report-processed'])
const tableRef = ref(null)
const drawerVisible = ref(false)
const selected = ref(null)
const processNote = ref('')
const processError = ref('')
const processing = ref(false)
const verdict = ref('')

const columns = [
  { key: 'id', label: '工单', sortable: true, width: '76px' },
  { key: 'reporter_display_id', label: '举报人', type: 'user-link', sortable: false },
  { key: 'reporter_nickname', label: '昵称', sortable: false },
  { key: 'target_type', label: '目标', type: 'mapped', map: { 1: '笔记', 2: '评论' }, sortable: false, width: '68px' },
  { key: 'target_id', label: '目标 ID', type: 'slot', sortable: false, width: '82px' },
  { key: 'target_summary', label: '内容摘要', type: 'slot', sortable: false },
  { key: 'reason', label: '原因', sortable: false, width: '110px' },
  { key: 'status', label: '状态', type: 'slot', sortable: false, width: '88px' },
  { key: 'created_at', label: '举报时间', type: 'date', sortable: true }
]

const searchFields = [
  {
    key: 'status', label: '处理状态', type: 'select', placeholder: '全部状态',
    options: [{ value: '', label: '全部状态' }, { value: '0', label: '待处理' }, { value: '1', label: '确认违规' }, { value: '2', label: '确认不违规' }]
  },
  {
    key: 'target_type', label: '目标类型', type: 'select', placeholder: '全部类型',
    options: [{ value: '', label: '全部类型' }, { value: '1', label: '笔记' }, { value: '2', label: '评论' }]
  }
]

const customActions = [
  {
    key: 'process', label: item => item.status === 0 ? '处理' : '查看',
    run: item => openDrawer(item)
  }
]

const statusText = status => ({ 0: '待处理', 1: '确认违规', 2: '确认不违规' }[status] || '未知')
const statusClass = status => status === 0 ? 'admin-status--warning' : (status === 1 ? 'admin-status--danger' : 'admin-status--success')

function formatDate(value) {
  if (!value) return '—'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString('zh-CN')
}

function openDrawer(item) {
  selected.value = item
  processNote.value = ''
  processError.value = ''
  verdict.value = ''
  drawerVisible.value = true
}

function jumpToTarget(item) {
  const isComment = item.target_type === 2
  const url = isComment
    ? `${window.location.origin}/post?id=${item.target_post_id}&targetCommentId=${item.target_id}`
    : `${window.location.origin}/post?id=${item.target_id}`
  window.open(url, '_blank', 'noopener')
}

async function submit(kind) {
  if (!selected.value || processing.value) return
  verdict.value = kind
  processing.value = true
  processError.value = ''
  try {
    const response = await adminApi.processReport(selected.value.id, { verdict: kind, note: processNote.value })
    if (!response?.success) throw new Error(response?.message || '处理失败')
    messageManager.success(kind === 'violation' ? '已确认违规，目标转入待审核' : '已确认不违规')
    drawerVisible.value = false
    await tableRef.value?.refreshData()
    emit('report-processed')
  } catch (error) {
    processError.value = error?.message || '处理失败，请稍后重试'
  } finally {
    processing.value = false
    verdict.value = ''
  }
}
</script>

<style scoped>
.report-detail { display: grid; gap: 20px; }
.report-meta { display: flex; flex-wrap: wrap; gap: 8px 12px; align-items: center; }
.report-section { display: grid; gap: 10px; }
.report-section h3 { margin: 0; font-size: 14px; color: var(--text-color-primary); }
.report-target {
  margin: 0;
  padding: 12px;
  border-radius: 8px;
  background: var(--bg-color-secondary);
  color: var(--text-color-primary);
  font-size: 14px;
  line-height: 1.65;
  white-space: pre-line;
}
.report-section dl { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px 16px; margin: 0; }
.report-section dl .wide { grid-column: 1 / -1; }
.report-section dt { color: var(--text-color-tertiary); font-size: 12px; margin-bottom: 2px; }
.report-section dd { margin: 0; font-size: 14px; line-height: 1.55; }
.pre-line { white-space: pre-line; }
.content-preview {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow: hidden;
  max-width: 300px;
  padding: 0;
  border: 0;
  background: none;
  color: var(--text-color-primary);
  font: inherit;
  font-size: 13px;
  line-height: 1.5;
  text-align: left;
  cursor: pointer;
}
.content-preview:hover { color: var(--primary-color); }
@media (max-width: 640px) {
  .report-section dl { grid-template-columns: 1fr; }
}
</style>
