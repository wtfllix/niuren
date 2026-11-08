<template>
  <section class="bot-admin">
    <p v-if="error" class="bot-error" role="alert">{{error}}</p>
    <template v-if="ready">
      <div class="bot-toolbar"><button class="bot-button primary" @click="start">创建内容草稿</button><span class="bot-muted">保存即发布，无需审核</span></div>
      <CrudTable ref="table" title="内容草稿" entity-name="草稿" api-endpoint="/admin/bot-drafts" :columns="columns" :form-fields="[]" :show-create-button="false" :allow-batch-delete="false" :custom-actions="[{key:'view',label:'编辑',title:'编辑、预览与发布',icon:'edit'}]" @custom-action="open($event.item.id)">
        <template #cell-status="{item}"><span class="bot-status">{{statusText[item.status]}}</span></template>
      </CrudTable>
      <AdminDrawer v-if="form && !preview" :visible="!!form" :title="current ? '查看与发布内容' : '新内容草稿'" size="lg"
        @update:visible="!$event && closeEditor()" @close="closeEditor">
        <div class="bot-admin bot-detail">
        <p v-if="current" class="bot-muted">{{statusText[current.status]}} · {{current.revision_id}} · 创建人 {{current.created_by}}</p>
        <form class="bot-form" @submit.prevent="save">
          <label>机器人<DropdownSelect v-model="botId" :disabled="!!current" :options="bots" placeholder="选择机器人" /></label>
          <label>标题<input v-model="form.title" maxlength="200" :disabled="locked" /></label>
          <label>正文<textarea v-model="form.content" :disabled="locked" placeholder="填写正文；支持现有安全换行和站内提及格式" /></label>
          <label>帖子分类<DropdownSelect v-model="form.category_id" :disabled="locked" :options="categories" placeholder="选择启用的分类" /></label>
          <label>标签（逗号分隔）<input v-model="tagText" :disabled="locked" /></label>
          <label>上传图片<input type="file" multiple accept="image/png,image/jpeg,image/webp,image/gif" :disabled="busy||locked" @change="images" /></label>
          <div class="bot-media"><div v-for="(url,index) in form.images" :key="url"><img :src="url" alt="草稿图片" /><button type="button" class="bot-button" :disabled="locked" @click="form.images.splice(index,1)">移除</button><label>图片描述<input v-model="form.imageDescriptions[url]" maxlength="500" :disabled="locked" /></label></div></div>
          <div class="bot-actions"><button class="bot-button primary" :disabled="busy||locked">保存并发布</button><button type="button" class="bot-button" :disabled="busy" @click="preview=true">预览</button><button type="button" class="bot-button" @click="form=null;current=null">关闭</button></div>
        </form>
        <template v-if="current">
          <p v-if="current.last_error" class="bot-error">{{current.last_error}}</p>
          <p v-if="dirty" class="bot-muted">有未保存修改，点击“保存并发布”即可发布新版本。</p>
          <div class="bot-actions">
            <button v-if="!locked" class="bot-button primary" :disabled="busy||dirty" @click="act('publish')">直接发布当前版本</button>
            <a v-if="current.post_id" :href="'/post?id='+current.post_id" target="_blank" rel="noopener">查看正式帖子</a>
          </div>
          <h3>版本差异</h3><p class="bot-muted">左侧为上一保存版本，右侧为当前版本。</p>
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
    </template>
  </section>
</template>
<script setup>
import {ref,computed,onMounted} from 'vue'
import {useRoute} from 'vue-router'
import CrudTable from '@/views/admin/components/CrudTable.vue'
import DropdownSelect from '@/components/DropdownSelect.vue'
import AdminDrawer from '../components/AdminDrawer.vue'
import AdminPostPreview from '../components/AdminPostPreview.vue'
import {sanitizeContent} from '@/utils/contentSecurity'
import {botApi,uploadBotImage,statusText} from './bot-api'
import './bot-admin.css'
const diffFields=['title','content','category_id','tags','images']
const diffLabels={title:'标题',content:'正文',category_id:'分类',tags:'标签',images:'图片'}
function formatDiff(value){if(Array.isArray(value))return value.map(item=>typeof item==='object'?(item.name||item.url||JSON.stringify(item)):String(item)).join('、')||'—';return value===undefined||value===null||value===''?'—':String(value)}
const route=useRoute(),ready=ref(false),error=ref(''),busy=ref(false),table=ref(null),form=ref(null),current=ref(null),botId=ref(null),bots=ref([]),categories=ref([]),tagText=ref(''),preview=ref(false),baseline=ref('')
const botProfiles=ref([])
const previewItem=computed(()=>{if(!form.value)return null;const bot=botProfiles.value.find(b=>String(b.id)===String(botId.value));return {...form.value,id:'bot-draft:'+(current.value?.revision_id || 'new'),content:current.value&&!dirty.value?current.value.body.content:sanitizeContent(form.value.content),tags:tagText.value.split(/[,，]/).map(t=>t.trim()).filter(Boolean),nickname:bot?.nickname || '官方机器人',user_avatar:bot?.avatar,official_bot:1,user_id:bot?.public_id,created_at:current.value?.created_at}})
const columns=[{key:'id',label:'ID',sortable:false},{key:'nickname',label:'机器人',sortable:false},{key:'title',label:'标题',sortable:false},{key:'status',label:'状态',type:'slot',sortable:false},{key:'updated_at',label:'更新时间',type:'date',sortable:false}]
const locked=computed(()=>!!current.value&&['published','publishing','superseded'].includes(current.value.status))
const dirty=computed(()=>!!current.value&&JSON.stringify([form.value,tagText.value])!==baseline.value)
const previous=computed(()=>{if(!current.value)return null;return current.value.versions.find(v=>v.revision_id!==current.value.revision_id)})
onMounted(async()=>{try{const o=await botApi('get','bot-options');botProfiles.value=o.bots;categories.value=o.categories.map(c=>({label:c.name,value:c.id}));bots.value=o.bots.map(b=>({label:b.nickname+(b.enabled?'':'（停用）'),value:b.id}));ready.value=true;if(route.query.draft_id)await open(route.query.draft_id);else if(route.query.bot_id)start()}catch(e){error.value=e.message}})
function closeEditor(){form.value=null;current.value=null;preview.value=false}
function start(){current.value=null;form.value={title:'',content:'',category_id:null,type:1,tags:[],images:[],imageDescriptions:{}};tagText.value='';botId.value=route.query.bot_id?Number(route.query.bot_id):null;preview.value=false;error.value=''}
async function open(id){try{current.value=await botApi('get',`bot-drafts/${id}`);botId.value=current.value.bot_id;form.value=JSON.parse(JSON.stringify(current.value.body));tagText.value=form.value.tags.join(', ');baseline.value=JSON.stringify([form.value,tagText.value]);preview.value=false}catch(e){error.value=e.message}}
async function save(){busy.value=true;error.value='';try{if(!botId.value)throw new Error('请选择机器人');const body={...form.value,tags:tagText.value.split(/[,，]/).map(t=>t.trim()).filter(Boolean)};const r=await botApi(current.value?'put':'post',current.value?`bot-drafts/${current.value.id}`:'bot-drafts',{bot_id:botId.value,revision_id:current.value?.revision_id,body});await open(r.id);await table.value.refreshData()}catch(e){error.value=e.message}finally{busy.value=false}}
async function act(action){busy.value=true;error.value='';try{const r=await botApi('post',`bot-drafts/${current.value.id}/${action}`,{revision_id:current.value.revision_id});await open(current.value.id);if(r.post_id)current.value.post_id=r.post_id;await table.value.refreshData()}catch(e){error.value=e.message;await open(current.value.id)}finally{busy.value=false}}
async function images(event){busy.value=true;error.value='';try{for(const file of event.target.files){if(form.value.images.length>=20)throw new Error('最多20张图片');form.value.images.push(await uploadBotImage(file))}}catch(e){error.value=e.message}finally{busy.value=false;event.target.value=''}}
</script>
