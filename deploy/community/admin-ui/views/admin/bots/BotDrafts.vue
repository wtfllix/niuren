<template>
  <section class="bot-admin">
    <p v-if="error" class="bot-error" role="alert">{{error}}</p>
    <template v-if="ready">
      <div class="bot-toolbar"><button class="bot-button primary" @click="start">创建内容草稿</button><span class="bot-muted">保存 → 机审或人工审批 → 手动发布</span></div>
      <CrudTable ref="table" title="内容草稿" entity-name="草稿" api-endpoint="/admin/bot-drafts" :columns="columns" :form-fields="[]" :show-create-button="false" :allow-batch-delete="false" :custom-actions="[{key:'view',label:'编辑',title:'编辑、预览与审核',icon:'edit'}]" @custom-action="open($event.item.id)">
        <template #cell-status="{item}"><span class="bot-status">{{statusText[item.status]}}</span></template>
      </CrudTable>
      <AdminDrawer v-if="form && !preview" :visible="!!form" :title="current ? '编辑与审核草稿' : '新内容草稿'" size="lg"
        @update:visible="!$event && closeEditor()" @close="closeEditor">
        <div class="bot-admin bot-detail">
        <p v-if="current" class="bot-muted">{{statusText[current.status]}} · {{current.revision_id}} · 创建人 {{current.created_by}} · 审核人 {{current.reviewed_by||'—'}}</p>
        <form class="bot-form" @submit.prevent="save">
          <label>机器人<DropdownSelect v-model="botId" :disabled="!!current" :options="bots" placeholder="选择机器人" /></label>
          <label>标题<input v-model="form.title" maxlength="200" :disabled="locked" /></label>
          <label>正文<textarea v-model="form.content" :disabled="locked" placeholder="填写正文；支持现有安全换行和站内提及格式" /></label>
          <label>帖子分类<DropdownSelect v-model="form.category_id" :disabled="locked" :options="categories" placeholder="选择启用的分类" /></label>
          <label>标签（逗号分隔）<input v-model="tagText" :disabled="locked" /></label>
          <label>上传图片<input type="file" multiple accept="image/png,image/jpeg,image/webp,image/gif" :disabled="busy||locked" @change="images" /></label>
          <div class="bot-media"><div v-for="(url,index) in form.images" :key="url"><img :src="url" alt="草稿图片" /><button type="button" class="bot-button" :disabled="locked" @click="form.images.splice(index,1)">移除</button><label>图片描述<input v-model="form.imageDescriptions[url]" maxlength="500" :disabled="locked" /></label></div></div>
          <div class="bot-actions"><button class="bot-button primary" :disabled="busy||locked">保存新版本</button><button type="button" class="bot-button" :disabled="busy" @click="preview=true">预览</button><button type="button" class="bot-button" @click="form=null;current=null">关闭</button></div>
        </form>
        <template v-if="current">
          <p class="bot-muted">{{safetyText[current.current.safety_result?.reason]||current.current.safety_result?.reason||'尚未进行图文安全检测'}}{{current.last_error?' · '+current.last_error:''}}</p>
          <p v-if="dirty" class="bot-error">有未保存修改；保存后旧审批失效，请重新审批。</p>
          <p v-if="currentReview?.manual_override" class="bot-muted">管理员人工批准 · 审核人 {{currentReview.reviewed_by}} · 原因：{{currentReview.remark}}</p>
          <div class="bot-actions">
            <button v-if="['draft','awaiting_review'].includes(current.status)" class="bot-button" :disabled="busy||dirty" @click="act('submit')">{{current.status==='awaiting_review'?'重试图文检测':'提交审核并检测图文'}}</button>
            <template v-if="current.status==='awaiting_review'"><button class="bot-button primary" :disabled="busy||dirty||current.current.safety_result?.reason!=='clean'" @click="act('approve')">批准当前版本</button><button class="bot-button" :disabled="busy||dirty" @click="act('reject')">驳回当前版本</button></template>
            <button v-if="['draft','awaiting_review'].includes(current.status) && current.current.safety_result?.reason!=='clean'" class="bot-button" :disabled="busy||dirty||!remark.trim()" @click="manualVisible=true">人工审批通过</button>
            <button v-if="current.status==='approved'" class="bot-button primary" :disabled="busy||dirty" @click="publishVisible=true">发布当前版本</button>
            <a v-if="current.post_id" :href="'/post?id='+current.post_id" target="_blank" rel="noopener">查看正式帖子</a>
          </div>
          <label v-if="['draft','awaiting_review'].includes(current.status)">审核备注（人工审批必填）<input v-model="remark" maxlength="500" placeholder="请填写人工检查结论和放行原因" /></label>
          <h3>版本差异</h3><p class="bot-muted">左侧为上一个审核版本（无审核时为上一保存版本），右侧为当前待审核版本。修改后必须重新批准。</p>
          <div class="bot-diff">
            <div><strong>先前版本</strong><dl class="bot-diff-fields"><template v-for="key in diffFields" :key="key"><dt>{{diffLabels[key]}}</dt><dd>{{formatDiff(previous?.body?.[key])}}</dd></template></dl></div>
            <div><strong>当前版本</strong><dl class="bot-diff-fields"><template v-for="key in diffFields" :key="key"><dt>{{diffLabels[key]}}</dt><dd>{{formatDiff(current.body?.[key])}}</dd></template></dl></div>
          </div>
        </template>
        </div>
      </AdminDrawer>
      <AdminPostPreview v-model:visible="preview" :item="previewItem">
        <template #context>{{dirty || !current ? '未保存修改' : '已保存版本'}} · {{current?.revision_id || '新草稿'}}</template>
      </AdminPostPreview>
      <AdminConfirmDialog v-model:visible="manualVisible" title="人工审批通过" :message="'确认已人工检查当前版本的全部图文，并按以下原因放行？\n'+remark" confirm-text="确认人工批准" @confirm="act('approve',true)" />
      <AdminConfirmDialog v-model:visible="publishVisible" title="发布当前版本" message="将以所选官方机器人身份发布这份已批准草稿。系统仍会检查全局暂停、配额和当前版本审批记录。" confirm-text="发布" @confirm="act('publish')" />
    </template>
  </section>
</template>
<script setup>
import {ref,computed,onMounted} from 'vue'
import {useRoute} from 'vue-router'
import CrudTable from '@/views/admin/components/CrudTable.vue'
import DropdownSelect from '@/components/DropdownSelect.vue'
import AdminConfirmDialog from '../components/AdminConfirmDialog.vue'
import AdminDrawer from '../components/AdminDrawer.vue'
import AdminPostPreview from '../components/AdminPostPreview.vue'
import {sanitizeContent} from '@/utils/contentSecurity'
import {botApi,uploadBotImage,statusText,safetyText} from './bot-api'
import './bot-admin.css'
const diffFields=['title','content','category_id','tags','images']
const diffLabels={title:'标题',content:'正文',category_id:'分类',tags:'标签',images:'图片'}
function formatDiff(value){if(Array.isArray(value))return value.map(item=>typeof item==='object'?(item.name||item.url||JSON.stringify(item)):String(item)).join('、')||'—';return value===undefined||value===null||value===''?'—':String(value)}
const route=useRoute(),ready=ref(false),error=ref(''),busy=ref(false),table=ref(null),form=ref(null),current=ref(null),botId=ref(null),bots=ref([]),categories=ref([]),tagText=ref(''),remark=ref(''),preview=ref(false),publishVisible=ref(false),manualVisible=ref(false),baseline=ref('')
const botProfiles=ref([])
const previewItem=computed(()=>{if(!form.value)return null;const bot=botProfiles.value.find(b=>String(b.id)===String(botId.value));return {...form.value,id:'bot-draft:'+(current.value?.revision_id || 'new'),content:current.value&&!dirty.value?current.value.body.content:sanitizeContent(form.value.content),tags:tagText.value.split(/[,，]/).map(t=>t.trim()).filter(Boolean),nickname:bot?.nickname || '官方机器人',user_avatar:bot?.avatar,official_bot:1,user_id:bot?.public_id,created_at:current.value?.created_at}})
const columns=[{key:'id',label:'ID',sortable:false},{key:'nickname',label:'机器人',sortable:false},{key:'title',label:'标题',sortable:false},{key:'status',label:'状态',type:'slot',sortable:false},{key:'updated_at',label:'更新时间',type:'date',sortable:false}]
const locked=computed(()=>!!current.value&&['published','publishing','superseded'].includes(current.value.status))
const dirty=computed(()=>!!current.value&&JSON.stringify([form.value,tagText.value])!==baseline.value)
const currentReview=computed(()=>current.value?.reviews.find(r=>r.revision_id===current.value.revision_id))
const previous=computed(()=>{if(!current.value)return null;const review=current.value.reviews.find(r=>r.revision_id!==current.value.revision_id);return current.value.versions.find(v=>v.revision_id===review?.revision_id)||current.value.versions.find(v=>v.revision_id!==current.value.revision_id)})
onMounted(async()=>{try{const o=await botApi('get','bot-options');botProfiles.value=o.bots;categories.value=o.categories.map(c=>({label:c.name,value:c.id}));bots.value=o.bots.map(b=>({label:b.nickname+(b.enabled?'':'（停用）'),value:b.id}));ready.value=true;if(route.query.bot_id)start()}catch(e){error.value=e.message}})
function closeEditor(){form.value=null;current.value=null;preview.value=false}
function start(){current.value=null;form.value={title:'',content:'',category_id:null,type:1,tags:[],images:[],imageDescriptions:{}};tagText.value='';botId.value=route.query.bot_id?Number(route.query.bot_id):null;preview.value=false;error.value=''}
async function open(id){try{current.value=await botApi('get',`bot-drafts/${id}`);botId.value=current.value.bot_id;form.value=JSON.parse(JSON.stringify(current.value.body));tagText.value=form.value.tags.join(', ');baseline.value=JSON.stringify([form.value,tagText.value]);preview.value=false;remark.value=''}catch(e){error.value=e.message}}
async function save(){busy.value=true;error.value='';try{if(!botId.value)throw new Error('请选择机器人');const body={...form.value,tags:tagText.value.split(/[,，]/).map(t=>t.trim()).filter(Boolean)};const r=await botApi(current.value?'put':'post',current.value?`bot-drafts/${current.value.id}`:'bot-drafts',{bot_id:botId.value,revision_id:current.value?.revision_id,body});await open(r.id);await table.value.refreshData()}catch(e){error.value=e.message}finally{busy.value=false}}
async function act(action,manualOverride=false){publishVisible.value=false;manualVisible.value=false;busy.value=true;error.value='';try{const r=await botApi('post',`bot-drafts/${current.value.id}/${action}`,{revision_id:current.value.revision_id,remark:remark.value,manual_override:manualOverride});await open(current.value.id);if(r.post_id)current.value.post_id=r.post_id;await table.value.refreshData()}catch(e){error.value=e.message;await open(current.value.id)}finally{busy.value=false}}
async function images(event){busy.value=true;error.value='';try{for(const file of event.target.files){if(form.value.images.length>=20)throw new Error('最多20张图片');form.value.images.push(await uploadBotImage(file))}}catch(e){error.value=e.message}finally{busy.value=false;event.target.value=''}}
</script>
