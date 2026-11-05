<template>
  <div class="admin-list-frame">
    <CrudTable ref="tableRef" title="笔记审核" entity-name="笔记" api-endpoint="/admin/posts-audit"
      :columns="columns" :form-fields="[]" :search-fields="searchFields" :custom-actions="customActions"
      :show-create-button="false" state-key="/admin/posts-audit" @close-filter="emit('closeFilter')">
      <template #cell-diagnosis="{ item }">
        <div v-if="hasDiagnosis(item)" class="violation-tags">
          <span v-if="item.diagnosis.title" class="admin-status admin-status--warning"
            :title="`标题命中违规词：${item.diagnosis.title}`">标题违规</span>
          <span v-if="item.diagnosis.content" class="admin-status admin-status--danger"
            :title="`内容命中违规词：${item.diagnosis.content}`">内容违规</span>
          <span v-if="item.diagnosis.tags?.length" class="admin-status admin-status--danger"
            :title="`命中违规标签：${item.diagnosis.tags.map(tag => tag.name || tag).join('、')}`">标签违规</span>
        </div>
        <span v-else class="admin-status admin-status--success">未命中本地词库</span>
      </template>
      <template #cell-machine="{ item }">
        <NiurenModerationStatus :post-id="item.id" />
      </template>
      <template #cell-preview="{ item }">
        <button type="button" class="cell-link" @click="openPreview(item)">预览</button>
      </template>
    </CrudTable>

    <PostPreviewDrawer v-model:visible="previewVisible" :post-id="previewId" :diagnosis="selectedItem?.diagnosis">
      <template #footer>
        <button type="button" class="admin-btn" @click="previewVisible = false">关闭</button>
        <button type="button" class="admin-btn admin-btn--danger" :disabled="drawerBusy" @click="rejectFromDrawer">
          拒绝发布
        </button>
        <button type="button" class="admin-btn admin-btn--primary" :disabled="drawerBusy" @click="approve(selectedItem)">
          审核通过
        </button>
      </template>
    </PostPreviewDrawer>
  </div>
</template>

<script setup>
import { ref } from 'vue'
import CrudTable from './components/CrudTable.vue'
import PostPreviewDrawer from './components/PostPreviewDrawer.vue'
import NiurenModerationStatus from './components/NiurenModerationStatus.vue'
import request from '@/api/request'
import messageManager from '@/utils/messageManager'
import { useConfirm } from './composables/useConfirm'

const emit = defineEmits(['closeFilter'])
const { showConfirm } = useConfirm()
const tableRef = ref(null)
const previewVisible = ref(false)
const previewId = ref(null)
const selectedItem = ref(null)
const busyAction = ref('')
const drawerBusy = ref(false)

const columns = [
  { key: 'id', label: 'ID', type: 'post-link', sortable: true, width: '76px' },
  { key: 'user_display_id', label: '作者', type: 'user-link', sortable: false },
  { key: 'nickname', label: '昵称', sortable: false },
  { key: 'machine', label: '图文机审', type: 'slot', sortable: false },
  { key: 'diagnosis', label: '审核线索', type: 'slot', sortable: false },
  { key: 'preview', label: '预览', type: 'slot', sortable: false, width: '72px' },
  { key: 'created_at', label: '发起时间', type: 'date', sortable: true }
]

const searchFields = [
  {
    key: 'diagnosis', label: '审核线索', type: 'select', placeholder: '全部',
    options: [{ value: '', label: '全部' }, { value: '1', label: '命中词库' }, { value: '0', label: '未命中' }]
  },
  { key: 'keyword', label: '关键词', placeholder: '搜索标题或内容' },
  { key: 'user_display_id', label: '作者', placeholder: '搜索作者小牛书号' }
]

function busyKey(key, item) {
  return `${key}:${item?.id}`
}

const customActions = [
  { key: 'preview', label: '预览', run: item => openPreview(item) },
  {
    key: 'approve', label: '通过', variant: 'success',
    busy: item => busyAction.value === busyKey('approve', item),
    run: item => approve(item)
  },
  {
    key: 'reject', label: '拒绝', variant: 'danger',
    confirm: item => `确定要拒绝笔记「${item.title || item.id}」吗？拒绝后内容不会发布。`,
    confirmText: '拒绝发布',
    busy: item => busyAction.value === busyKey('reject', item),
    run: item => reject(item)
  },
  {
    key: 'delete', label: '删除', more: true, danger: true,
    confirm: item => `确定要删除笔记「${item.title || item.id}」吗？此操作不可撤销。`,
    confirmText: '删除笔记',
    run: item => removeItem(item)
  }
]

function hasDiagnosis(item) {
  const diagnosis = item?.diagnosis
  return !!(diagnosis && (diagnosis.title || diagnosis.content || diagnosis.tags?.length))
}

function openPreview(item) {
  selectedItem.value = item
  previewId.value = item.id
  previewVisible.value = true
}

async function approve(item) {
  return perform(item, 'approve')
}

async function reject(item) {
  return perform(item, 'reject')
}

async function rejectFromDrawer() {
  const item = selectedItem.value
  if (!item) return
  try {
    await showConfirm({
      title: '拒绝发布',
      message: `确定要拒绝笔记「${item.title || item.id}」吗？拒绝后内容不会发布。`,
      confirmText: '拒绝发布',
      danger: true
    })
    await perform(item, 'reject')
  } catch (error) {
    if (error !== false && error !== undefined) messageManager.error(error?.message || '操作失败')
  }
}

async function perform(item, action) {
  if (!item) return
  busyAction.value = busyKey(action, item)
  if (previewVisible.value) drawerBusy.value = true
  try {
    const result = await request.put(`/admin/posts-audit/${item.id}/${action}`)
    if (!result?.success) throw new Error(result?.message || '操作失败')
    messageManager.success(action === 'approve' ? '审核通过' : '已拒绝发布')
    previewVisible.value = false
    selectedItem.value = null
    await tableRef.value?.refreshData()
  } catch (error) {
    messageManager.error(error?.message || '操作失败，请稍后重试')
  } finally {
    busyAction.value = ''
    drawerBusy.value = false
  }
}

async function removeItem(item) {
  const result = await request.delete(`/admin/posts/${item.id}`)
  if (!result?.success) throw new Error(result?.message || '删除失败')
  messageManager.success('笔记已删除')
  if (previewVisible.value) previewVisible.value = false
  await tableRef.value?.refreshData()
}
</script>

<style scoped>
.violation-tags { display: flex; flex-wrap: wrap; gap: 4px; }
</style>
