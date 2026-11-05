<template>
  <div class="crud-table">
    <div class="table-header">
      <div class="header-left">
        <form v-if="searchFields.length" class="search-bar desktop-only" role="search" @submit.prevent="handleSearch">
          <div class="search-inputs">
            <label v-for="field in searchFields" :key="field.key" class="search-field">
              <span class="sr-only">{{ field.label || field.placeholder }}</span>
              <select v-if="field.type === 'select'" v-model="searchParams[field.key]" class="admin-select search-control"
                :aria-label="field.label || field.placeholder">
                <option v-for="option in selectOptions(field)" :key="String(option.value)" :value="option.value">
                  {{ option.label }}
                </option>
              </select>
              <input v-else v-model="searchParams[field.key]" :type="field.type || 'text'"
                :placeholder="field.placeholder || field.label" class="admin-input search-control"
                :aria-label="field.label || field.placeholder" />
            </label>
          </div>
          <div class="search-actions">
            <button type="submit" class="admin-btn admin-btn--sm">应用筛选</button>
            <button type="button" class="admin-btn admin-btn--ghost admin-btn--sm" @click="clearSearch">清空</button>
          </div>
        </form>

        <Teleport v-if="isMobile && searchFields.length && teleportReady" to="#mobile-filter-container">
          <form class="mobile-search-bar" role="search" @submit.prevent="handleSearch">
            <div class="mobile-search-inputs">
              <label v-for="field in searchFields" :key="field.key" class="admin-field">
                <span class="admin-label">{{ field.label || field.placeholder }}</span>
                <select v-if="field.type === 'select'" v-model="searchParams[field.key]" class="admin-select">
                  <option v-for="option in selectOptions(field)" :key="String(option.value)" :value="option.value">
                    {{ option.label }}
                  </option>
                </select>
                <input v-else v-model="searchParams[field.key]" :type="field.type || 'text'"
                  :placeholder="field.placeholder || field.label" class="admin-input" />
              </label>
            </div>
            <div class="mobile-search-actions">
              <button type="submit" class="admin-btn admin-btn--primary admin-btn--block">应用筛选</button>
              <button type="button" class="admin-btn admin-btn--block" @click="clearSearch">清空条件</button>
            </div>
          </form>
        </Teleport>
      </div>

      <div v-if="!batchMode" class="table-actions">
        <button v-if="allowBatchDelete" type="button" class="admin-btn admin-btn--sm" @click="toggleBatchMode">
          批量选择
        </button>
        <button v-if="showCreateButton" type="button" class="admin-btn admin-btn--primary admin-btn--sm"
          @click="createItem">
          <SvgIcon name="publish" />
          新增{{ entityName }}
        </button>
        <button type="button" class="admin-btn admin-btn--ghost admin-btn--sm" :disabled="loading" @click="refreshData">
          <SvgIcon name="reload" />
          {{ loading ? '刷新中…' : '刷新' }}
        </button>
      </div>
      <div v-else class="table-actions batch-actions">
        <span class="batch-count">已选 {{ selectedItems.length }} 项</span>
        <button type="button" class="admin-btn admin-btn--sm" @click="toggleSelectAll">
          {{ isAllSelected ? '取消全选' : '全选本页' }}
        </button>
        <slot name="batch-actions" :selected="selectedItems" />
        <button type="button" class="admin-btn admin-btn--sm admin-btn--danger"
          :disabled="selectedItems.length === 0" @click="batchDelete">
          删除所选 ({{ selectedItems.length }})
        </button>
        <button type="button" class="admin-btn admin-btn--ghost admin-btn--sm" @click="toggleBatchMode">
          退出批量
        </button>
      </div>
    </div>

    <div v-if="loadError" class="admin-alert admin-alert--error table-alert" role="alert">
      <span>列表加载失败：{{ loadError }}</span>
      <button type="button" class="admin-btn admin-btn--sm" @click="loadData(pagination.page)">重试</button>
    </div>

    <div ref="tableContainer" class="table-container">
      <table class="data-table">
        <thead>
          <tr>
            <th v-if="batchMode" class="checkbox-column">
              <input type="checkbox" :checked="isAllSelected" aria-label="选择本页全部记录" @change="toggleSelectAll" />
            </th>
            <th v-for="column in columns" :key="column.key" :style="column.width ? { width: column.width } : null">
              <div class="th-content">
                <span>{{ column.label }}</span>
                <span v-if="column.sortable !== false" class="sort-buttons">
                  <button type="button" class="sort-btn"
                    :class="{ active: sortField === column.key && sortOrder === 'asc' }"
                    :aria-label="`按${column.label}升序`" @click="handleSort(column.key, 'asc')">▲</button>
                  <button type="button" class="sort-btn"
                    :class="{ active: sortField === column.key && sortOrder === 'desc' }"
                    :aria-label="`按${column.label}降序`" @click="handleSort(column.key, 'desc')">▼</button>
                </span>
              </div>
            </th>
            <th class="actions-heading">操作</th>
          </tr>
        </thead>

        <tbody v-if="loading && !data.length">
          <tr v-for="row in 6" :key="`skeleton-${row}`" class="skeleton-row">
            <td v-if="batchMode" class="checkbox-column"><span class="admin-skeleton-line" /></td>
            <td v-for="column in columns" :key="column.key"><span class="admin-skeleton-line" /></td>
            <td><span class="admin-skeleton-line" /></td>
          </tr>
        </tbody>

        <tbody v-else-if="!data.length">
          <tr>
            <td :colspan="columnCount" class="table-state-cell">
              <div class="admin-empty">
                <strong>{{ hasActiveFilters ? '没有符合筛选条件的记录' : `暂无${entityName}记录` }}</strong>
                <span>{{ hasActiveFilters ? '可以清空筛选后重试。' : '数据产生后会出现在这里。' }}</span>
                <button v-if="hasActiveFilters" type="button" class="admin-btn admin-btn--sm" @click="clearSearch">
                  清空筛选条件
                </button>
              </div>
            </td>
          </tr>
        </tbody>

        <tbody v-else>
          <tr v-for="item in data" :key="rowId(item)">
            <td v-if="batchMode" class="checkbox-column">
              <input v-model="selectedItems" type="checkbox" :value="rowId(item)"
                :aria-label="`选择 ${itemLabel(item)}`" />
            </td>
            <td v-for="column in columns" :key="column.key" :class="`admin-cell admin-cell--${column.type || 'text'}`">
              <slot v-if="column.type === 'slot'" :name="`cell-${column.key}`" :item="item" :column="column">
                {{ cellText(item, column) }}
              </slot>

              <button v-else-if="column.type === 'image'" type="button" class="image-cell-button"
                :aria-label="`查看${column.label}大图`" @click="showImage(item[column.key] || defaultAvatarFor(item))">
                <img :src="item[column.key] || defaultAvatarFor(item)" :alt="`${column.label}：${itemLabel(item)}`"
                  class="table-image" @error="handleImageError" />
              </button>

              <button v-else-if="column.type === 'image-gallery'" type="button" class="cell-link"
                :disabled="loadingGallery === item.id" @click="showMediaGallery(item)">
                {{ loadingGallery === item.id ? '读取中…' : (item.type === 2 ? '查看视频' : '查看图片') }}
              </button>

              <span v-else-if="column.type === 'date'">{{ formatDate(item[column.key]) }}</span>

              <span v-else-if="column.type === 'mapped'">{{ mappedText(item, column) }}</span>

              <span v-else-if="column.type === 'status'" class="status-text"
                :class="column.statusMap?.[item[column.key]]?.class">
                {{ column.statusMap?.[item[column.key]]?.text || item[column.key] || '—' }}
              </span>

              <span v-else-if="column.type === 'boolean'" class="status-text">
                {{ item[column.key] ? (column.trueText || '是') : (column.falseText || '否') }}
              </span>

              <span v-else-if="column.type === 'array'">{{ arrayText(item[column.key]) }}</span>

              <button v-else-if="column.type === 'user-link' && item[column.key]" type="button" class="cell-link"
                @click="openUserProfile(item, column.key)">
                {{ item[column.key] }}
              </button>

              <button v-else-if="column.type === 'post-link' && item[column.key]" type="button" class="cell-link"
                @click="openPostDetail(item, column.key)">
                {{ item[column.key] }}
              </button>

              <button v-else-if="column.type === 'comment-link' && item[column.key]" type="button" class="cell-link"
                @click="openPostWithCommentId(item, column.key)">
                {{ item[column.key] }}
              </button>

              <button v-else-if="column.type === 'tags'" type="button" class="cell-link" @click="showTags(item)">
                标签 ({{ Array.isArray(item[column.key]) ? item[column.key].length : 0 }})
              </button>

              <button v-else-if="column.type === 'personality-tags'" type="button" class="cell-link"
                @click="showPersonalityTags(item)">
                个性标签
              </button>

              <div v-else-if="column.type === 'content'" class="cell-content">
                <button type="button" class="cell-text-button" :title="cellText(item, column)"
                  @click="showDetail(item, column)">
                  <span class="cell-content-clamp">{{ cellText(item, column) }}</span>
                </button>
                <button v-if="needsDetail(item, column)" type="button" class="cell-detail-link"
                  @click="showDetail(item, column)">
                  查看全文
                </button>
              </div>

              <span v-else class="cell-text">{{ cellText(item, column) }}</span>
            </td>
            <td class="actions-cell">
              <div class="row-actions">
                <button v-for="action in visibleActions(item)" :key="action.key" type="button" class="row-action"
                  :class="actionClass(action)" :disabled="isActionDisabled(action, item)"
                  :aria-label="actionAria(action, item)" @click.stop="handleAction(action, item)">
                  <span v-if="isActionBusy(action, item)" class="admin-spinner" aria-hidden="true"></span>
                  <SvgIcon v-else-if="action.icon" :name="action.icon" />
                  <span>{{ actionLabel(action, item) }}</span>
                </button>
                <AdminMoreMenu v-if="moreActions(item).length" :items="moreActions(item)"
                  :label="`更多${entityName}操作`" @select="handleMoreAction($event, item)" />
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <div v-if="pagination.total > 0" class="pagination">
      <div class="pagination-info">
        共 {{ pagination.total }} 条记录，第 {{ pagination.page }} / {{ pagination.pages }} 页
      </div>
      <div class="pagination-controls">
        <label class="page-size">
          <span class="sr-only">每页条数</span>
          <select v-model.number="pagination.limit" class="admin-select" @change="handlePageSize">
            <option v-for="size in pageSizeOptions" :key="size" :value="size">{{ size }} 条/页</option>
          </select>
        </label>
        <button type="button" class="admin-btn admin-btn--sm" :disabled="pagination.page <= 1"
          @click="changePage(pagination.page - 1)">上一页</button>
        <span class="page-numbers">
          <template v-for="(page, index) in getPageNumbers()" :key="`${page}-${index}`">
            <span v-if="page === '...'" class="page-ellipsis" aria-hidden="true">…</span>
            <button v-else type="button" class="admin-btn admin-btn--sm"
              :class="page === pagination.page ? 'admin-btn--primary' : ''" :aria-current="page === pagination.page ? 'page' : undefined"
              :disabled="page === pagination.page" @click="changePage(page)">
              {{ page }}
            </button>
          </template>
        </span>
        <button type="button" class="admin-btn admin-btn--sm" :disabled="pagination.page >= pagination.pages"
          @click="changePage(pagination.page + 1)">下一页</button>
      </div>
    </div>

    <DetailModal v-model:visible="showDetailModal" :title="detailTitle" :content="detailContent"
      @close="closeDetailModal" />
    <ImageViewer v-model:visible="showImageModalVisible" :images="[currentImage]" :initial-index="0"
      @close="closeImageModal" />
    <ImageViewer v-model:visible="showImageCarouselVisible"
      :images="currentImages.map(img => img.image_url || img)" :initial-index="0" @close="closeImageCarousel" />
    <VideoPlayerModal v-model:visible="showVideoModalVisible" :video-url="currentVideoUrl"
      :poster-url="currentPosterUrl" @close="closeVideoModal" />
    <TagsModal v-model:visible="showTagsModalVisible" :title="tagsModalTitle" :tags="currentTags"
      @close="closeTagsModal" />
    <PersonalityTagsModal v-model:visible="showPersonalityTagsModalVisible" :user-data="currentUserData"
      @close="closePersonalityTagsModal" />

    <FormModal v-model:visible="showFormModal" :title="`${showCreateModal ? '新增' : '编辑'}${entityName}`"
      :form-fields="formFields" v-model:form-data="formData" :confirm-text="showCreateModal ? '创建' : '保存'"
      :loading="formLoading" :error="formError" :size="formModalSize" :tabbed="formModalTabs" :columns="formColumns"
      @submit="submitForm" @close="closeModals" />

    <AdminConfirmDialog v-model:visible="confirmState.visible" :title="confirmState.title"
      :message="confirmState.message" :confirm-text="confirmState.confirmText" :cancel-text="confirmState.cancelText"
      :show-cancel="confirmState.showCancel" :danger="confirmState.danger" @confirm="handleConfirm"
      @cancel="handleCancel" />
  </div>
</template>

<script setup>
import { computed, onMounted, onUnmounted, reactive, ref } from 'vue'
import { useRouter } from 'vue-router'
import SvgIcon from '@/components/SvgIcon.vue'
import DetailModal from './DetailModal.vue'
import FormModal from './FormModal.vue'
import ImageViewer from '@/components/ImageViewer.vue'
import VideoPlayerModal from './VideoPlayerModal.vue'
import TagsModal from './TagsModal.vue'
import PersonalityTagsModal from './PersonalityTagsModal.vue'
import AdminConfirmDialog from './AdminConfirmDialog.vue'
import AdminMoreMenu from './AdminMoreMenu.vue'
import request from '@/api/request'
import { useConfirm } from '../composables/useConfirm'
import messageManager from '@/utils/messageManager'
import { getDefaultAvatar } from '@/utils/imageUtils'

const props = defineProps({
  title: { type: String, required: true },
  entityName: { type: String, required: true },
  apiEndpoint: { type: String, required: true },
  columns: { type: Array, required: true },
  formFields: { type: Array, required: true },
  searchFields: { type: Array, default: () => [] },
  defaultSortField: { type: String, default: '' },
  defaultSortOrder: { type: String, default: '' },
  customActions: { type: Array, default: () => [] },
  defaultSearchParams: { type: Object, default: () => ({}) },
  allowBatchDelete: { type: Boolean, default: true },
  showCreateButton: { type: Boolean, default: true },
  createRoute: { type: String, default: '' },
  editRoute: { type: Function, default: null },
  pageSizeOptions: { type: Array, default: () => [20, 50, 100] },
  formModalSize: { type: String, default: 'md' },
  formModalTabs: { type: Boolean, default: false },
  formColumns: { type: Number, default: 1 },
  createDefaults: { type: Object, default: () => ({}) },
  stateKey: { type: String, default: '' }
})

const router = useRouter()
const emit = defineEmits(['custom-action', 'close-filter', 'row-click'])
const { confirmState, showConfirm, handleConfirm, handleCancel } = useConfirm()
const isMobile = ref(false)
const teleportReady = ref(false)
const data = ref([])
const loading = ref(false)
const loadError = ref('')
const pagination = reactive({ page: 1, limit: 20, total: 0, pages: 0 })
const sortField = ref(props.defaultSortField)
const sortOrder = ref(props.defaultSortOrder)
const searchParams = reactive({})
const appliedSearch = ref({})
const selectedItems = ref([])
const batchMode = ref(false)
const showCreateModal = ref(false)
const showEditModal = ref(false)
const formData = ref({})
const editingItem = ref(null)
const formLoading = ref(false)
const formError = ref('')
const showDetailModal = ref(false)
const detailTitle = ref('')
const detailContent = ref('')
const showImageModalVisible = ref(false)
const currentImage = ref('')
const showImageCarouselVisible = ref(false)
const currentImages = ref([])
const loadingGallery = ref(null)
const showTagsModalVisible = ref(false)
const currentTags = ref([])
const tagsModalTitle = ref('')
const showPersonalityTagsModalVisible = ref(false)
const currentUserData = ref({})
const showVideoModalVisible = ref(false)
const currentVideoUrl = ref('')
const currentPosterUrl = ref('')
const actionBusy = ref('')
let requestSequence = 0
let mediaQuery
let mobileHandler
let teleportObserver
let teleportTimer

const storageKey = computed(() => `niuren-admin-list:${props.stateKey || props.apiEndpoint}`)

const showFormModal = computed({
  get: () => showCreateModal.value || showEditModal.value,
  set: (value) => {
    if (!value) { showCreateModal.value = false; showEditModal.value = false }
  }
})

const hasActiveFilters = computed(() => Object.values(appliedSearch.value).some(value => value !== '' && value !== null && value !== undefined))
const columnCount = computed(() => props.columns.length + 1 + (batchMode.value ? 1 : 0))

function rowId(item) {
  return item?.id ?? item?.user_id ?? item?.key ?? JSON.stringify(item)
}

function itemLabel(item) {
  return item?.nickname || item?.title || item?.username || `#${rowId(item)}`
}

function selectOptions(field) {
  const options = field.options || []
  if (options.some(option => String(option.value) === '')) return options
  return [{ value: '', label: field.placeholder || '全部' }, ...options]
}

function defaultAvatarFor(item) {
  return getDefaultAvatar(item.user_display_id || item.user_id || item.id)
}

function stripHtml(value) {
  if (typeof value !== 'string') return value
  if (typeof document === 'undefined') return value.replace(/<[^>]*>/g, '')
  const div = document.createElement('div')
  div.innerHTML = value
  return (div.textContent || '').trim()
}

function cellText(item, column) {
  if (typeof column.format === 'function') {
    try {
      const formatted = column.format(item[column.key], item)
      return formatted === null || formatted === undefined || formatted === '' ? '—' : String(formatted)
    } catch { /* fall through */ }
  }
  let value = item?.[column.key]
  if (column.type === 'content') value = stripHtml(value)
  if (value === null || value === undefined || value === '') return '—'
  if (Array.isArray(value)) return arrayText(value)
  if (typeof value === 'object') {
    if (value.name) return String(value.name)
    try { return JSON.stringify(value) } catch { return '—' }
  }
  return String(value)
}

function arrayText(value) {
  if (!Array.isArray(value)) return value || '—'
  return value.map(entry => {
    if (entry === null || entry === undefined) return ''
    if (typeof entry === 'object') return entry.name || entry.label || entry.title || JSON.stringify(entry)
    return String(entry)
  }).filter(Boolean).join('、') || '—'
}

function mappedText(item, column) {
  const value = item[column.key]
  return column.map?.[value] || value || '—'
}

function formatDate(value) {
  if (!value) return '—'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString('zh-CN', {
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit'
  })
}

function needsDetail(item, column) {
  const text = cellText(item, column)
  return typeof column.getDetailContent === 'function' || String(text).length > 90
}

function actionLabel(action, item) {
  return typeof action.label === 'function' ? action.label(item) : (action.label || action.title || action.key)
}

function actionAria(action, item) {
  const label = actionLabel(action, item)
  return typeof action.aria === 'function' ? action.aria(item) : (action.aria || label)
}

function actionClass(action) {
  if (action.variant === 'danger' || action.danger) return 'is-danger'
  if (action.variant === 'primary') return 'is-primary'
  if (action.variant === 'success') return 'is-success'
  return ''
}

function isActionBusy(action, item) {
  return (typeof action.busy === 'function' && action.busy(item)) || actionBusy.value === `${action.key}:${rowId(item)}`
}

function isActionDisabled(action, item) {
  return isActionBusy(action, item) || (typeof action.disabled === 'function' && action.disabled(item))
}

function visibleActions(item) {
  const actions = props.customActions.length ? props.customActions : defaultActions()
  return actions.filter(action => !action.more && (!action.show || action.show(item)))
}

function moreActions(item) {
  const actions = props.customActions.length ? props.customActions : defaultActions()
  return actions
    .filter(action => action.more && (!action.show || action.show(item)))
    .map(action => ({
      key: action.key,
      label: actionLabel(action, item),
      danger: action.danger || action.variant === 'danger',
      disabled: isActionDisabled(action, item)
    }))
}

function defaultActions() {
  return [
    { key: 'edit', label: '编辑', icon: 'edit', run: item => editItem(item) },
    {
      key: 'delete', label: '删除', more: true, danger: true,
      confirm: item => `确定要删除${props.entityName}「${itemLabel(item)}」吗？此操作不可撤销。`,
      confirmText: '删除',
      run: item => performDelete(item)
    }
  ]
}

function getAction(item, key) {
  const actions = props.customActions.length ? props.customActions : defaultActions()
  return actions.find(action => action.key === key)
}

async function handleMoreAction(key, item) {
  const action = getAction(item, key)
  if (!action) return
  await handleAction(action, item)
}

async function handleAction(action, item) {
  if (isActionDisabled(action, item)) return
  if (action.confirm) {
    const message = typeof action.confirm === 'function' ? action.confirm(item) : String(action.confirm)
    try {
      await showConfirm({
        title: action.confirmTitle || '确认操作',
        message,
        confirmText: action.confirmText || actionLabel(action, item),
        danger: action.danger || action.variant === 'danger'
      })
    } catch {
      return
    }
  }
  const busyKey = `${action.key}:${rowId(item)}`
  actionBusy.value = busyKey
  try {
    if (typeof action.run === 'function') {
      await action.run(item)
    } else {
      emit('custom-action', { action: action.key, item })
    }
  } catch (error) {
    if (error !== false) messageManager.error(error?.message || '操作失败，请稍后重试')
  } finally {
    if (actionBusy.value === busyKey) actionBusy.value = ''
  }
}

function toggleBatchMode() {
  batchMode.value = !batchMode.value
  if (!batchMode.value) selectedItems.value = []
}

const isAllSelected = computed(() => data.value.length > 0 && selectedItems.value.length === data.value.length)

function toggleSelectAll() {
  selectedItems.value = isAllSelected.value ? [] : data.value.map(item => rowId(item))
}

function saveState() {
  try {
    sessionStorage.setItem(storageKey.value, JSON.stringify({
      page: pagination.page,
      limit: pagination.limit,
      search: appliedSearch.value,
      sortField: sortField.value,
      sortOrder: sortOrder.value
    }))
  } catch { /* storage may be unavailable */ }
}

function restoreState() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(storageKey.value) || 'null')
    if (!saved || typeof saved !== 'object') return
    pagination.page = Number(saved.page) || 1
    pagination.limit = [20, 50, 100].includes(Number(saved.limit)) ? Number(saved.limit) : 20
    sortField.value = saved.sortField || props.defaultSortField
    sortOrder.value = saved.sortOrder || props.defaultSortOrder
    Object.assign(appliedSearch.value, saved.search || {})
    Object.assign(searchParams, saved.search || {})
  } catch { /* ignore malformed state */ }
}

function initSearch() {
  for (const field of props.searchFields) searchParams[field.key] = props.defaultSearchParams[field.key] ?? ''
  appliedSearch.value = { ...props.defaultSearchParams }
}

async function loadData(targetPage = pagination.page, options = {}) {
  const sequence = ++requestSequence
  loading.value = !options.silent
  loadError.value = ''
  try {
    const params = new URLSearchParams({
      page: String(targetPage),
      limit: String(pagination.limit)
    })
    for (const [key, value] of Object.entries(appliedSearch.value)) {
      if (value !== '' && value !== null && value !== undefined) params.append(key, String(value))
    }
    if (sortField.value && sortOrder.value) {
      params.append('sortField', sortField.value)
      params.append('sortOrder', sortOrder.value)
    }
    const result = await request.get(props.apiEndpoint, { params })
    if (sequence !== requestSequence) return
    if (!result?.success) throw new Error(result?.message || '加载失败')
    const payload = result.data
    const rows = Array.isArray(payload?.data) ? payload.data : (Array.isArray(payload) ? payload : [])
    const pageInfo = payload?.pagination || {}
    let total = Number(pageInfo.total ?? payload?.total ?? rows.length) || 0
    let pages = Number(pageInfo.pages ?? pageInfo.totalPages ?? (total ? Math.ceil(total / pagination.limit) : 0)) || 0
    if (pagination.limit && pageInfo.limit) pagination.limit = Number(pageInfo.limit) || pagination.limit
    if (!rows.length && total > 0 && targetPage > 1) {
      pagination.page = targetPage - 1
      return loadData(pagination.page, { silent: options.silent })
    }
    data.value = rows
    pagination.page = Number(pageInfo.page ?? targetPage) || targetPage
    pagination.total = total
    pagination.pages = pages
    selectedItems.value = []
    saveState()
  } catch (error) {
    if (sequence !== requestSequence) return
    loadError.value = error?.message || '请稍后重试'
    data.value = []
    pagination.total = 0
    pagination.pages = 0
  } finally {
    if (sequence === requestSequence) loading.value = false
  }
}

function handleSearch() {
  appliedSearch.value = { ...searchParams }
  pagination.page = 1
  loadData(1)
  if (isMobile.value) emit('close-filter')
}

function clearSearch() {
  for (const field of props.searchFields) searchParams[field.key] = ''
  appliedSearch.value = {}
  pagination.page = 1
  loadData(1)
  if (isMobile.value) emit('close-filter')
}

function handleSort(field, order) {
  sortField.value = field
  sortOrder.value = order
  pagination.page = 1
  loadData(1)
}

function changePage(page) {
  if (page < 1 || page > pagination.pages || page === pagination.page) return
  pagination.page = page
  loadData(page)
}

function handlePageSize() {
  if (![20, 50, 100].includes(Number(pagination.limit))) pagination.limit = 20
  pagination.page = 1
  loadData(1)
}

function getPageNumbers() {
  const total = pagination.pages
  const current = pagination.page
  if (total <= 7) return Array.from({ length: total }, (_, index) => index + 1)
  const pages = [1]
  const start = Math.max(2, current - 1)
  const end = Math.min(total - 1, current + 1)
  if (start > 2) pages.push('...')
  for (let page = start; page <= end; page += 1) pages.push(page)
  if (end < total - 1) pages.push('...')
  pages.push(total)
  return pages
}

function refreshData() {
  selectedItems.value = []
  return loadData(pagination.page)
}

function createItem() {
  if (props.createRoute) {
    router.push(props.createRoute)
    return
  }
  editingItem.value = null
  formData.value = { ...props.createDefaults }
  formError.value = ''
  showCreateModal.value = true
}

async function editItem(item) {
  if (props.editRoute) {
    router.push(props.editRoute(item))
    return
  }
  editingItem.value = item
  formError.value = ''
  if (props.apiEndpoint === '/admin/posts') {
    try {
      const result = await request.get(`${props.apiEndpoint}/${item.id}`)
      formData.value = normalizeEditData(result?.data || item)
    } catch {
      formData.value = normalizeEditData(item)
    }
  } else {
    formData.value = normalizeEditData(item)
  }
  showEditModal.value = true
}

function normalizeEditData(item) {
  const next = {}
  for (const [key, value] of Object.entries(item || {})) {
    if (key === 'tags') {
      next.tags = Array.isArray(value) ? value.map(tag => typeof tag === 'object' ? tag.name : tag) : []
    } else if (key === 'images') {
      if (item.type === 2) {
        const videoUrl = Array.isArray(value) && value.length ? value[0] : (item.video_url || '')
        next.video_url = videoUrl
        next.cover_url = item.cover_url || ''
        next.video_upload = videoUrl ? { url: videoUrl, coverUrl: item.cover_url || '', uploaded: true, preview: videoUrl } : null
        next.images = []
      } else {
        next.image_urls = Array.isArray(value) ? value : []
      }
    } else if (key === 'interests') {
      if (Array.isArray(value)) next.interests = value
      else if (typeof value === 'string') {
        try { next.interests = JSON.parse(value) } catch { next.interests = value.split(',').map(v => v.trim()).filter(Boolean) }
      }
    } else {
      next[key] = value
    }
  }
  return next
}

async function submitForm(payload) {
  formLoading.value = true
  formError.value = ''
  try {
    const isCreate = showCreateModal.value
    const result = isCreate
      ? await request.post(props.apiEndpoint, payload)
      : await request.put(`${props.apiEndpoint}/${editingItem.value.id}`, payload)
    if (!result?.success) throw new Error(result?.message || '操作失败，请稍后重试')
    messageManager.success(`${props.entityName}${isCreate ? '创建' : '更新'}成功`)
    closeModals()
    await loadData(pagination.page, { silent: true })
  } catch (error) {
    formError.value = error?.message || '操作失败，请稍后重试'
  } finally {
    formLoading.value = false
  }
}

function closeModals() {
  showCreateModal.value = false
  showEditModal.value = false
  editingItem.value = null
  formError.value = ''
  formData.value = {}
}

async function performDelete(item) {
  const result = await request.delete(`${props.apiEndpoint}/${rowId(item)}`)
  if (!result?.success) throw new Error(result?.message || '删除失败，请稍后重试')
  messageManager.success(`${props.entityName}已删除`)
  selectedItems.value = selectedItems.value.filter(id => id !== rowId(item))
  await loadData(pagination.page, { silent: true })
}

async function deleteItem(item) {
  try {
    await showConfirm({
      title: '删除确认',
      message: `确定要删除${props.entityName}「${itemLabel(item)}」吗？此操作不可撤销。`,
      confirmText: '删除',
      danger: true
    })
    await performDelete(item)
  } catch (error) {
    if (error !== false && error !== undefined) messageManager.error(error?.message || '删除失败')
  }
}

async function batchDelete() {
  if (!selectedItems.value.length) {
    messageManager.warning('请选择要删除的记录')
    return
  }
  try {
    await showConfirm({
      title: '批量删除确认',
      message: `确定要删除选中的 ${selectedItems.value.length} 条${props.entityName}吗？此操作不可撤销。`,
      confirmText: `删除 ${selectedItems.value.length} 条`,
      danger: true
    })
    const result = await request.delete(props.apiEndpoint, { data: { ids: selectedItems.value } })
    if (!result?.success) throw new Error(result?.message || '批量删除失败')
    messageManager.success('批量删除成功')
    selectedItems.value = []
    batchMode.value = false
    await loadData(pagination.page, { silent: true })
  } catch (error) {
    if (error !== false && error !== undefined) messageManager.error(error?.message || '批量删除失败')
  }
}

function showDetail(item, column) {
  detailTitle.value = `${column.label} - ${props.entityName} #${rowId(item)}`
  if (typeof column.getDetailContent === 'function') {
    detailContent.value = column.getDetailContent(item) || ''
  } else {
    const value = cellText(item, column)
    detailContent.value = value === '—' ? '—' : escapeHtml(value).replace(/\n/g, '<br>')
  }
  showDetailModal.value = true
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]))
}

function closeDetailModal() {
  showDetailModal.value = false
  detailTitle.value = ''
  detailContent.value = ''
}

function showImage(url) {
  currentImage.value = url
  showImageModalVisible.value = true
}

function closeImageModal() {
  showImageModalVisible.value = false
  currentImage.value = ''
}

async function showImageGallery(postId) {
  loadingGallery.value = postId
  try {
    const result = await request.get(`/admin/posts/${postId}`)
    if (!result?.success) throw new Error(result?.message || '获取笔记图片失败')
    currentImages.value = (result.data?.images || []).map((url, index) => ({ id: index + 1, image_url: url }))
    showImageCarouselVisible.value = true
  } catch (error) {
    messageManager.error(error?.message || '获取笔记图片失败')
  } finally {
    loadingGallery.value = null
  }
}

function closeImageCarousel() {
  showImageCarouselVisible.value = false
  currentImages.value = []
}

async function showMediaGallery(item) {
  if (item.type !== 2) return showImageGallery(item.id)
  loadingGallery.value = item.id
  try {
    const result = await request.get(`/admin/posts/${item.id}`)
    if (!result?.success) throw new Error(result?.message || '获取视频信息失败')
    currentVideoUrl.value = result.data?.video_url || ''
    currentPosterUrl.value = result.data?.images?.[0] || result.data?.cover_url || ''
    showVideoModalVisible.value = true
  } catch (error) {
    messageManager.error(error?.message || '获取视频信息失败')
  } finally {
    loadingGallery.value = null
  }
}

function closeVideoModal() {
  showVideoModalVisible.value = false
  currentVideoUrl.value = ''
  currentPosterUrl.value = ''
}

function showTags(item) {
  currentTags.value = Array.isArray(item.tags) ? item.tags : []
  tagsModalTitle.value = `标签 - ${itemLabel(item)}`
  showTagsModalVisible.value = true
}

function closeTagsModal() {
  showTagsModalVisible.value = false
  currentTags.value = []
  tagsModalTitle.value = ''
}

async function showPersonalityTags(item) {
  showPersonalityTagsModalVisible.value = true
  currentUserData.value = { ...item, personalityTags: null }
  try {
    const result = await request.get(`/users/${item.user_id}/personality-tags`)
    if (result?.success) currentUserData.value = { ...item, personalityTags: result.data }
  } catch { /* keep empty state */ }
}

function closePersonalityTagsModal() {
  showPersonalityTagsModalVisible.value = false
  currentUserData.value = {}
}

function handleImageError(event) {
  event.target.src = getDefaultAvatar('0')
}

function openUserProfile(item, fieldKey) {
  const userDisplayId = fieldKey ? item[fieldKey] : (item.user_display_id || item.user_id)
  if (userDisplayId) window.open(`${window.location.origin}/user/${userDisplayId}`, '_blank', 'noopener')
}

function openPostDetail(item) {
  window.open(`${window.location.origin}/post?id=${item.id}`, '_blank', 'noopener')
}

function openPostWithCommentId(item) {
  window.open(`${window.location.origin}/post?id=${item.post_id}&targetCommentId=${item.id}`, '_blank', 'noopener')
}

function setupMobileWatcher() {
  if (typeof window === 'undefined' || !window.matchMedia) return
  mediaQuery = window.matchMedia('(max-width: 960px)')
  mobileHandler = () => { isMobile.value = mediaQuery.matches }
  mobileHandler()
  mediaQuery.addEventListener?.('change', mobileHandler)
  mediaQuery.addListener?.(mobileHandler)
}

function checkTeleportTarget() {
  teleportReady.value = !!document.getElementById('mobile-filter-container')
  if (!teleportReady.value) teleportTimer = window.setTimeout(checkTeleportTarget, 120)
}

function setupTeleportWatcher() {
  if (typeof MutationObserver === 'undefined') return
  teleportObserver = new MutationObserver(() => {
    teleportReady.value = !!document.getElementById('mobile-filter-container')
  })
  teleportObserver.observe(document.body, { childList: true, subtree: true })
}

onMounted(() => {
  initSearch()
  restoreState()
  setupMobileWatcher()
  setupTeleportWatcher()
  checkTeleportTarget()
  loadData(pagination.page)
})

onUnmounted(() => {
  if (teleportTimer) clearTimeout(teleportTimer)
  teleportObserver?.disconnect()
  if (mediaQuery) {
    mediaQuery.removeEventListener?.('change', mobileHandler)
    mediaQuery.removeListener?.(mobileHandler)
  }
})

defineExpose({ refreshData, loadData, data, pagination, selectedItems, clearSearch, openCreate: createItem, openEdit: editItem })
</script>

<style scoped>
.crud-table {
  display: flex;
  flex-direction: column;
  min-height: 0;
  height: 100%;
  background: var(--bg-color-primary);
}

.table-header {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  justify-content: space-between;
  gap: 12px 20px;
  padding: 14px 24px;
  border-bottom: 1px solid var(--border-color-primary);
  background: var(--bg-color-secondary);
  flex-shrink: 0;
}

.header-left { flex: 1 1 520px; min-width: 0; }
.search-bar { display: flex; flex-wrap: wrap; align-items: flex-end; gap: 12px; }
.search-inputs { display: flex; flex-wrap: wrap; gap: 10px; flex: 1 1 auto; }
.search-field { display: block; min-width: 136px; }
.search-control { min-width: 136px; height: 34px; min-height: 34px; font-size: 13px; }
.search-actions { display: flex; gap: 6px; align-items: center; }
.table-actions { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; flex-shrink: 0; }
.batch-actions { width: 100%; justify-content: flex-end; }
.batch-count { font-size: 13px; color: var(--admin-muted); margin-right: 4px; }
.table-alert { margin: 12px 24px 0; }

.table-container {
  flex: 1;
  min-height: 0;
  overflow: auto;
  overscroll-behavior: contain;
}

.data-table {
  width: 100%;
  border-collapse: separate;
  border-spacing: 0;
  table-layout: auto;
}

.data-table th,
.data-table td {
  padding: 11px 14px;
  border-bottom: 1px solid var(--admin-table-border);
  text-align: left;
  vertical-align: middle;
  overflow-wrap: anywhere;
  white-space: normal;
}

.data-table th {
  position: sticky;
  top: 0;
  z-index: 3;
  background: var(--admin-table-head);
  color: var(--text-color-primary);
  font-size: 13px;
  font-weight: 600;
  white-space: nowrap;
  border-bottom: 1px solid var(--border-color-primary);
}

.data-table td { font-size: 13px; color: var(--text-color-primary); }
.data-table tr:hover td { background: var(--bg-color-secondary); }
.data-table tbody tr:last-child td { border-bottom: 0; }

.checkbox-column { width: 44px; text-align: center; padding-left: 12px !important; padding-right: 8px !important; }
.checkbox-column input { width: 16px; height: 16px; accent-color: var(--primary-color); cursor: pointer; }

.actions-heading,
.actions-cell {
  position: sticky;
  right: 0;
  width: 1%;
  min-width: 220px;
  text-align: right !important;
  background: var(--bg-color-primary);
  z-index: 2;
}

.actions-heading {
  z-index: 4;
  background: var(--admin-table-head);
}

.data-table tr:hover .actions-cell { background: var(--bg-color-secondary); }
.row-actions { display: inline-flex; align-items: center; justify-content: flex-end; gap: 4px; flex-wrap: wrap; }

.row-action {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  min-height: 32px;
  padding: 0 8px;
  border: 1px solid transparent;
  border-radius: 7px;
  background: transparent;
  color: var(--text-color-secondary);
  font: inherit;
  font-size: 13px;
  line-height: 1;
  cursor: pointer;
  white-space: nowrap;
}
.row-action:hover:not(:disabled) { background: var(--bg-color-secondary); color: var(--primary-color); }
.row-action:disabled { opacity: .5; cursor: not-allowed; }
.row-action svg { width: 16px; height: 16px; }
.row-action.is-primary { color: var(--primary-color); font-weight: 600; }
.row-action.is-success { color: var(--admin-success); font-weight: 600; }
.row-action.is-danger { color: var(--admin-danger); }

.th-content { display: inline-flex; align-items: center; gap: 4px; }
.sort-buttons { display: inline-flex; flex-direction: column; gap: 0; }
.sort-btn {
  width: 18px;
  height: 13px;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--admin-faint);
  font-size: 9px;
  line-height: 1;
  cursor: pointer;
  border-radius: 2px;
}
.sort-btn:hover,
.sort-btn.active { color: var(--primary-color); background: var(--bg-color-tertiary); }

.table-image {
  width: 36px;
  height: 36px;
  object-fit: cover;
  border-radius: 7px;
  display: block;
}
.image-cell-button { padding: 0; border: 0; background: transparent; cursor: zoom-in; border-radius: 7px; }
.image-cell-button:focus-visible { outline: 2px solid var(--admin-focus); outline-offset: 2px; }

.cell-link,
.cell-text-button,
.cell-detail-link {
  max-width: 100%;
  padding: 0;
  border: 0;
  background: none;
  color: var(--text-color-secondary);
  font: inherit;
  text-align: left;
  text-decoration: underline;
  text-underline-offset: 2px;
  cursor: pointer;
  overflow-wrap: anywhere;
}
.cell-link:hover,
.cell-text-button:hover,
.cell-detail-link:hover { color: var(--primary-color); }
.cell-link:disabled { opacity: .55; cursor: progress; }
.admin-cell--user-link .cell-link,
.admin-cell--post-link .cell-link,
.admin-cell--comment-link .cell-link { white-space: nowrap; }
.cell-detail-link { display: block; margin-top: 3px; color: var(--admin-info); font-size: 12px; text-decoration: none; }

.cell-content { max-width: 320px; }
.cell-content-clamp {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow: hidden;
  line-height: 1.5;
  white-space: normal;
}
.cell-text { display: inline-block; max-width: 320px; line-height: 1.5; }
.admin-cell--date { white-space: nowrap; }
.admin-cell--user-link,
.admin-cell--post-link,
.admin-cell--comment-link { white-space: nowrap; }
.status-text { display: inline-block; font-size: 13px; font-weight: 600; white-space: nowrap; }
.status-text.status-pending { color: var(--admin-warning); }
.status-text.status-unpassed { color: var(--admin-danger); }
.status-text.status-published { color: var(--admin-success); }
.status-text.status-draft { color: var(--admin-muted); }

.skeleton-row td { height: 50px; }
.skeleton-row .admin-skeleton-line { width: 80%; }

.table-state-cell { padding: 0 !important; }
.table-state-cell .admin-empty { min-height: 260px; }

.pagination {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 10px 24px;
  border-top: 1px solid var(--border-color-primary);
  background: var(--bg-color-secondary);
  flex-shrink: 0;
}
.pagination-info { color: var(--admin-muted); font-size: 13px; }
.pagination-controls { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.page-size .admin-select { min-height: 32px; height: 32px; font-size: 12px; padding: 4px 8px; }
.page-numbers { display: flex; align-items: center; gap: 4px; }
.page-ellipsis { padding: 0 4px; color: var(--admin-muted); }

.mobile-search-bar { padding: 20px; }
.mobile-search-inputs { display: grid; gap: 16px; margin-bottom: 16px; }
.mobile-search-actions { display: grid; gap: 10px; }

@media (max-width: 1200px) {
  .header-left { flex-basis: 100%; }
  .table-actions { margin-left: auto; }
}

@media (max-width: 960px) {
  .desktop-only { display: none; }
  .table-header { justify-content: stretch; padding: 12px 16px; }
  .header-left { display: none; }
  .table-actions { width: 100%; justify-content: center; }
  .table-actions .admin-btn { flex: 1 1 auto; }
  .data-table th,
  .data-table td { padding: 10px 12px; }
  .actions-heading,
  .actions-cell { min-width: 132px; }
  .row-action { min-height: 40px; padding: 0 7px; }
  .row-action span { font-size: 12px; }
  .cell-content { max-width: 220px; }
  .pagination { justify-content: center; padding: 10px 12px; }
  .pagination-info { width: 100%; text-align: center; }
  .pagination-controls { justify-content: center; }
}
</style>
