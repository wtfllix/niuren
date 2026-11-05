<template>
  <div class="admin-list-frame">
    <CrudTable ref="tableRef" title="笔记管理" entity-name="笔记" api-endpoint="/admin/posts" :columns="columns"
      :form-fields="formFields" :search-fields="searchFields" state-key="/admin/posts"
      form-modal-size="lg" form-modal-tabs :form-columns="2" :create-defaults="createDefaults" :custom-actions="customActions">
      <template #cell-status="{ item }">
        <span class="admin-status" :class="statusClass(item)">{{ statusText(item) }}</span>
      </template>
      <template #cell-title="{ item }">
        <button type="button" class="cell-title-button" @click="openPreview(item)">
          <span class="cell-title-text">{{ item.title || '未命名笔记' }}</span>
        </button>
      </template>
    </CrudTable>

    <PostPreviewDrawer v-model:visible="previewVisible" :post-id="previewId">
      <template #footer="{ post }">
        <button type="button" class="admin-btn" @click="previewVisible = false">关闭</button>
        <button type="button" class="admin-btn admin-btn--primary" :disabled="!post" @click="editPost(post)">
          编辑笔记
        </button>
      </template>
    </PostPreviewDrawer>
  </div>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue'
import CrudTable from '@/views/admin/components/CrudTable.vue'
import PostPreviewDrawer from '@/views/admin/components/PostPreviewDrawer.vue'
import { getCategories } from '@/api/categories'
import request from '@/api/request'
import messageManager from '@/utils/messageManager'

const tableRef = ref(null)
const categories = ref([])
const previewVisible = ref(false)
const previewId = ref(null)

const columns = [
  { key: 'id', label: 'ID', type: 'post-link', sortable: true, width: '76px' },
  { key: 'title', label: '标题', type: 'slot', sortable: false },
  { key: 'user_display_id', label: '作者', type: 'user-link', sortable: false },
  { key: 'category', label: '分类', sortable: false, width: '92px' },
  { key: 'type', label: '类型', type: 'mapped', map: { 1: '图文', 2: '视频' }, sortable: false, width: '72px' },
  { key: 'status', label: '状态', type: 'slot', sortable: false, width: '96px' },
  { key: 'images', label: '媒体', type: 'image-gallery', sortable: false, width: '92px' },
  { key: 'view_count', label: '浏览', sortable: true, width: '78px' },
  { key: 'like_count', label: '点赞', sortable: true, width: '78px' },
  { key: 'comment_count', label: '评论', sortable: true, width: '78px' },
  { key: 'created_at', label: '发布时间', type: 'date', sortable: true }
]

const statusMap = {
  0: { text: '已发布', class: 'admin-status--success' },
  1: { text: '草稿', class: 'admin-status--muted' },
  2: { text: '待审核', class: 'admin-status--warning' },
  3: { text: '未过审', class: 'admin-status--danger' }
}

function statusText(item) {
  return statusMap[item.status]?.text || '未知'
}
function statusClass(item) {
  return statusMap[item.status]?.class || 'admin-status--muted'
}

const createDefaults = { type: 1, status: 1, view_count: 0, tags: [], images: [], image_urls: [] }

const formFields = computed(() => [
  {
    key: 'title', label: '标题', type: 'text', required: true, placeholder: '请输入笔记标题',
    group: '内容', span: 2
  },
  {
    key: 'content', label: '正文', type: 'textarea', required: true, placeholder: '请输入笔记正文',
    group: '内容', span: 2, tall: true
  },
  {
    key: 'user_id', label: '作者用户 ID', type: 'number', required: true, group: '发布设置', span: 1,
    placeholder: '请输入作者内部数字 ID',
    description: '当前只支持按内部数字 ID 填写，没有可搜索的作者选择器；不会改变作者权限。'
  },
  {
    key: 'category_id', label: '分类', type: 'select', required: true, group: '发布设置', span: 1,
    options: categories.value.map(category => ({ value: category.id, label: category.name }))
  },
  {
    key: 'type', label: '笔记类型', type: 'select', required: true, group: '发布设置', span: 1,
    options: [{ value: 1, label: '图文笔记' }, { value: 2, label: '视频笔记' }]
  },
  {
    key: 'status', label: '状态', type: 'select', required: true, group: '发布设置', span: 1,
    options: [{ value: 0, label: '已发布' }, { value: 1, label: '草稿' }, { value: 2, label: '待审核' }, { value: 3, label: '未过审' }]
  },
  {
    key: 'view_count', label: '浏览量', type: 'number', placeholder: '可选', min: 0,
    group: '发布设置', span: 1
  },
  {
    key: 'tags', label: '标签', type: 'tags', maxTags: 10, group: '发布设置', span: 2
  },
  {
    key: 'images', label: '图片上传', type: 'multi-image-upload', maxImages: 9,
    condition: { field: 'type', value: 1 }, group: '媒体', span: 2,
    description: '图片会在保存时上传并提交；上传完成前不会保存，请等待进度结束。'
  },
  {
    key: 'video_upload', label: '视频上传', type: 'video-upload',
    condition: { field: 'type', value: 2 }, group: '媒体', span: 2,
    description: '视频和封面处理完成后才会保存；处理中请勿重复点击保存。'
  }
])

const searchFields = computed(() => [
  { key: 'title', label: '标题', placeholder: '搜索标题' },
  {
    key: 'category_id', label: '分类', type: 'select', placeholder: '全部分类',
    options: [{ value: '', label: '全部分类' }, { value: 'null', label: '未知' }, ...categories.value.map(category => ({ value: category.id, label: category.name }))]
  },
  {
    key: 'type', label: '类型', type: 'select', placeholder: '全部类型',
    options: [{ value: '', label: '全部类型' }, { value: '1', label: '图文' }, { value: '2', label: '视频' }]
  },
  {
    key: 'status', label: '笔记状态', type: 'select', placeholder: '全部状态',
    options: [{ value: '', label: '全部状态' }, { value: '0', label: '已发布' }, { value: '1', label: '草稿' }, { value: '2', label: '待审核' }, { value: '3', label: '未过审' }]
  },
  { key: 'user_display_id', label: '作者', placeholder: '搜索作者小牛书号' }
])

const customActions = [
  { key: 'preview', label: '预览', run: item => openPreview(item) },
  { key: 'edit', label: '编辑', run: item => editPost(item) },
  {
    key: 'delete', label: '删除', more: true, danger: true,
    confirm: item => `确定要删除笔记「${item.title || item.id}」吗？此操作不可撤销。`,
    confirmText: '删除笔记',
    run: item => removePost(item)
  }
]

function openPreview(item) {
  previewId.value = item.id
  previewVisible.value = true
}

function editPost(item) {
  previewVisible.value = false
  if (!item) return
  tableRef.value?.openEdit(item)
}

async function removePost(item) {
  const result = await request.delete(`/admin/posts/${item.id}`)
  if (!result?.success) throw new Error(result?.message || '删除失败')
  messageManager.success('笔记已删除')
  await tableRef.value?.refreshData()
}

onMounted(async () => {
  try {
    const response = await getCategories()
    categories.value = Array.isArray(response?.data) ? response.data : []
  } catch {
    categories.value = []
  }
})
</script>

<style scoped>
.cell-title-button {
  display: block;
  max-width: 280px;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--text-color-primary);
  font: inherit;
  font-size: 13px;
  font-weight: 600;
  text-align: left;
  cursor: pointer;
}
.cell-title-button:hover { color: var(--primary-color); }
.cell-title-text {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow: hidden;
  line-height: 1.5;
}
</style>
