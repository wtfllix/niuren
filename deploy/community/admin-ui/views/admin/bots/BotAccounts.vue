<template>
  <section class="bot-admin">
    <p v-if="error" class="bot-error" role="alert">{{error}}</p>
    <p v-if="message" role="status">{{message}}</p>
    <template v-if="ready">
      <section v-if="settings" class="bot-panel">
        <h2>全局运行设置</h2>
        <form class="bot-compact-form" @submit.prevent="saveSettings">
          <label class="bot-checkbox"><input v-model="settings.pause_all" type="checkbox" />全局暂停外部草稿与发布</label>
          <label>每日总发布上限<input v-model.number="settings.daily_publish_limit" type="number" min="0" max="10000" required /></label>
          <label>每机器人每日发布上限<input v-model.number="settings.max_posts_per_bot_per_day" type="number" min="0" max="10000" required /></label>
          <button class="bot-button primary" :disabled="busy">保存全局设置</button>
        </form>
        <p class="bot-muted">暂停不会删除已有草稿；n8n 提交和正式发布都会停止。</p>
      </section>

      <div class="bot-toolbar"><button class="bot-button primary" @click="edit()">创建机器人</button><span class="bot-muted">n8n 只能通过受限 API 创建草稿，仍需人工送审、批准和发布。</span></div>
      <CrudTable ref="table" title="机器人账号" entity-name="机器人" api-endpoint="/admin/bots" :columns="columns" :form-fields="[]" :show-create-button="false" :allow-batch-delete="false" :custom-actions="actions" @custom-action="edit($event.item)" />

      <AdminDrawer v-if="form" :visible="!!form" :title="form.id ? '机器人详情与外部接入' : '创建机器人'" size="lg"
        @update:visible="!$event && closeEditor()" @close="closeEditor">
        <div class="bot-admin bot-detail">
        <form class="bot-form" @submit.prevent="save">
          <label>昵称<input v-model="form.nickname" maxlength="100" required /></label>
          <label>简介<textarea v-model="form.bio" maxlength="2000" /></label>
          <label>默认帖子分类<DropdownSelect v-model="form.default_category_id" :options="categories" placeholder="选择分类" /></label>
          <template v-if="form.id">
            <label>上传头像<input type="file" accept="image/png,image/jpeg,image/webp,image/gif" :disabled="busy||!!form.retired_at" @change="avatar" /></label>
            <div v-if="form.avatar" class="bot-media"><img :src="form.avatar" alt="机器人头像" /></div>
            <label class="bot-checkbox"><input v-model="form.enabled" type="checkbox" :disabled="!!form.retired_at" />允许审核通过后发布</label>
            <p class="bot-muted">官方身份由服务端机器人注册表验证，不能由 Workflow 请求参数指定。</p>
          </template>
          <div class="bot-actions"><button class="bot-button primary" :disabled="busy||!!form.retired_at">保存</button><button type="button" class="bot-button" @click="form=null">关闭</button><button v-if="form.id&&!form.retired_at" type="button" class="bot-button" @click="retireVisible=true">退役机器人</button><RouterLink v-if="form.id&&!form.retired_at" :to="'/admin/bot-drafts?bot_id='+form.id">创建内容草稿</RouterLink></div>
        </form>
        <section v-if="form.id" class="bot-subpanel">
          <h3>允许的 Workflow</h3>
          <p class="bot-muted">专用密钥只显示一次。撤销立即生效；轮换后旧密钥立即失效。</p>
          <div class="bot-compact-form"><label>Workflow ID<input v-model="workflowForm.workflow_id" maxlength="100" placeholder="daily-esports" /></label><label>显示名称<input v-model="workflowForm.label" maxlength="100" /></label><button type="button" class="bot-button primary" :disabled="busy||!!form.retired_at" @click="createWorkflow">创建凭据</button></div>
          <p v-if="issuedSecret" role="status" class="bot-secret">新 API 密钥：<code>{{issuedSecret}}</code></p>
          <p v-if="!workflows.length" class="bot-muted">尚未配置 Workflow</p>
          <div v-else class="bot-log"><table><thead><tr><th>Workflow</th><th>前缀</th><th>状态</th><th>最近使用</th><th>操作</th></tr></thead><tbody><tr v-for="item in workflows" :key="item.id"><td>{{item.workflow_id}}<br /><span class="bot-muted">{{item.label}}</span></td><td><code>{{item.secret_prefix }}…</code></td><td>{{item.revoked_at?'已撤销':'启用'}}</td><td>{{time(item.last_used_at)}}</td><td><button v-if="!item.revoked_at" type="button" class="bot-button" :disabled="busy" @click="askWorkflow('rotate',item)">轮换</button><button v-if="!item.revoked_at" type="button" class="bot-button" :disabled="busy" @click="askWorkflow('revoke',item)">撤销</button></td></tr></tbody></table></div>
        </section>
        <section v-if="form.id" class="bot-subpanel">
          <h3>最近外部内容提交</h3>
          <p v-if="!externalRequests.length" class="bot-muted">暂无外部提交</p>
          <div v-else class="bot-log"><table><thead><tr><th>Workflow / 外部 ID</th><th>草稿</th><th>请求次数</th><th>最近请求</th></tr></thead><tbody><tr v-for="item in externalRequests" :key="item.workflow_id+item.external_id"><td>{{item.workflow_id}} / {{item.external_id}}</td><td><RouterLink :to="'/admin/bot-drafts?draft_id='+item.draft_id">{{item.draft_id}}</RouterLink></td><td>{{item.request_count}}</td><td>{{time(item.last_requested_at)}}</td></tr></tbody></table></div>
        </section>
        <template v-if="form.id"><h3>发布记录</h3><p v-if="!history.length" class="bot-muted">暂无发布记录</p><div class="bot-log"><table v-if="history.length"><thead><tr><th>帖子</th><th>发布人</th><th>发布时间</th></tr></thead><tbody><tr v-for="row in history" :key="row.id"><td><a :href="'/post/'+row.post_id" target="_blank" rel="noopener">{{row.title||'帖子已删除'}}</a></td><td>{{row.published_by}}</td><td>{{row.published_at}}</td></tr></tbody></table></div></template>
        </div>
      </AdminDrawer>

      <section class="bot-panel">
        <h3>最近操作记录</h3>
        <p v-if="!logs.length" class="bot-muted">暂无操作记录</p>
        <div v-else class="bot-log"><table><thead><tr><th>时间</th><th>管理员</th><th>操作</th><th>机器人 / 草稿</th></tr></thead><tbody><tr v-for="row in logs" :key="row.id"><td>{{row.created_at}}</td><td>{{row.admin_id}}</td><td>{{row.action}}</td><td>{{row.bot_id||'—'}} / {{row.draft_id||'—'}}</td></tr></tbody></table></div>
      </section>

      <AdminConfirmDialog v-model:visible="retireVisible" title="退役机器人" message="退役后不再生成或发布，历史帖子和审计记录将保留。" confirm-text="退役机器人" danger @confirm="retire" />
      <AdminConfirmDialog v-model:visible="workflowConfirmVisible" :danger="workflowPending?.action==='revoke'" :title="workflowPending?.action==='rotate'?'轮换 Workflow 密钥':'撤销 Workflow'" :message="workflowPending?.action==='rotate'?'旧密钥会立即失效，新密钥只展示一次。':'撤销后该 Workflow 不能再提交内容。'" :confirm-text="workflowPending?.action==='rotate'?'轮换':'撤销'" @confirm="confirmWorkflow" />
    </template>
  </section>
</template>
<script setup>
import {ref,onMounted} from 'vue'
import CrudTable from '@/views/admin/components/CrudTable.vue'
import DropdownSelect from '@/components/DropdownSelect.vue'
import AdminConfirmDialog from '../components/AdminConfirmDialog.vue'
import AdminDrawer from '../components/AdminDrawer.vue'
import {botApi,uploadBotImage} from './bot-api'
import './bot-admin.css'
const ready=ref(false),error=ref(''),message=ref(''),busy=ref(false),form=ref(null),history=ref([]),table=ref(null),categories=ref([]),retireVisible=ref(false),settings=ref(null),logs=ref([]),workflows=ref([]),externalRequests=ref([]),workflowForm=ref({workflow_id:'',label:''}),issuedSecret=ref(''),workflowConfirmVisible=ref(false),workflowPending=ref(null)
const columns=[{key:'id',label:'ID',sortable:false},{key:'avatar',label:'头像',type:'image',sortable:false},{key:'nickname',label:'昵称',sortable:false},{key:'workflow_count',label:'Workflow',sortable:false},{key:'last_external_id',label:'最近外部提交',sortable:false},{key:'enabled',label:'可发布',type:'boolean',sortable:false},{key:'retired_at',label:'退役时间',type:'date',sortable:false}]
const actions=[{key:'edit',label:'编辑',title:'编辑、Workflow 与发布记录',icon:'edit'}]
function time(value){return value?new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',dateStyle:'short',timeStyle:'medium'}).format(new Date(value)):'—'}
onMounted(async()=>{try{const [o,s,l]=await Promise.all([botApi('get','bot-options'),botApi('get','bot-settings'),botApi('get','bot-audit')]);categories.value=o.categories.map(c=>({label:c.name,value:c.id}));settings.value={...s,pause_all:!!s.pause_all,pause_auto_publish:!!s.pause_auto_publish,default_review_required:!!s.default_review_required};logs.value=l.data.slice(0,10);ready.value=true}catch(e){error.value=e.message}})
function closeEditor(){form.value=null;history.value=[];workflows.value=[];externalRequests.value=[]}
function edit(row){
  error.value='';message.value='';history.value=[];workflows.value=[];externalRequests.value=[];issuedSecret.value='';workflowForm.value={workflow_id:'',label:''}
  form.value=row?{...row,enabled:!!row.enabled}:{nickname:'',bio:'',default_category_id:null}
  if(row)Promise.all([botApi('get',`bots/${row.id}/publications`),botApi('get',`bots/${row.id}/workflows`),botApi('get',`bots/${row.id}/external-requests`)])
    .then(([publications,workflowResult,external])=>{history.value=publications.data;workflows.value=workflowResult.data;externalRequests.value=external.data})
    .catch(e=>{error.value=e.message})
}
async function save(){
  busy.value=true;error.value='';message.value=''
  try{
    const payload={...form.value}
    const result=await botApi(form.value.id?'put':'post',form.value.id?`bots/${form.value.id}`:'bots',payload)
    if(!form.value.id)form.value={...form.value,id:result.id,enabled:false}
    message.value='机器人设置已保存'
    await table.value.refreshData()
  }catch(e){error.value=e.message}finally{busy.value=false}
}
async function createWorkflow(){
  busy.value=true;error.value='';issuedSecret.value=''
  try{const result=await botApi('post',`bots/${form.value.id}/workflows`,workflowForm.value);issuedSecret.value=result.api_key;workflowForm.value={workflow_id:'',label:''};await loadWorkflowData()}catch(e){error.value=e.message}finally{busy.value=false}
}
async function loadWorkflowData(){
  const [workflowResult,external]=await Promise.all([botApi('get',`bots/${form.value.id}/workflows`),botApi('get',`bots/${form.value.id}/external-requests`)]);
  workflows.value=workflowResult.data;externalRequests.value=external.data;await table.value.refreshData();
}
function askWorkflow(action,item){workflowPending.value={action,item};workflowConfirmVisible.value=true}
async function confirmWorkflow(){
  const pending=workflowPending.value;workflowConfirmVisible.value=false;if(!pending)return
  busy.value=true;error.value='';issuedSecret.value=''
  try{const result=await botApi('post',`bot-workflows/${pending.item.id}/${pending.action==='rotate'?'rotate':'revoke'}`,{});if(result.api_key)issuedSecret.value=result.api_key;await loadWorkflowData()}catch(e){error.value=e.message}finally{busy.value=false}
}
async function saveSettings(){
  busy.value=true;error.value='';message.value=''
  try{settings.value=await botApi('put','bot-settings',{...settings.value,pause_all:!!settings.value.pause_all,pause_auto_publish:true,default_review_required:true});settings.value={...settings.value,pause_all:!!settings.value.pause_all};message.value='全局设置已保存'}
  catch(e){error.value=e.message}finally{busy.value=false}
}
async function avatar(event){if(!event.target.files[0])return;busy.value=true;try{form.value.avatar=await uploadBotImage(event.target.files[0])}catch(e){error.value=e.message}finally{busy.value=false;event.target.value=''}}
async function retire(){retireVisible.value=false;busy.value=true;try{await botApi('post',`bots/${form.value.id}/retire`,{});form.value=null;await table.value.refreshData()}catch(e){error.value=e.message}finally{busy.value=false}}
</script>
