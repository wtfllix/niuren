<template>
  <section class="bot-admin">
    <p v-if="error && !form" class="bot-error" role="alert">{{error}}</p>
    <p v-if="message && !form" role="status">{{message}}</p>
    <template v-if="ready">
      <section v-if="settings" class="bot-panel">
        <h2>全局运行设置</h2>
        <form class="bot-compact-form" @submit.prevent="saveSettings">
          <label class="bot-checkbox"><input v-model="settings.pause_all" type="checkbox" />全局暂停外部草稿与发布</label>
          <label>每日总发布上限<input v-model.number="settings.daily_publish_limit" type="number" min="0" max="10000" required /></label>
          <label>每机器人每日发布上限<input v-model.number="settings.max_posts_per_bot_per_day" type="number" min="0" max="10000" required /></label>
          <button class="admin-btn admin-btn--primary" :disabled="busy">保存全局设置</button>
        </form>
        <p class="bot-muted">暂停不会删除已有草稿；n8n 提交和正式发布都会停止。</p>
      </section>

      <div class="bot-toolbar"><button class="admin-btn admin-btn--primary" @click="edit()">创建机器人</button><span class="bot-muted">n8n 只能通过受限 API 创建草稿，仍需人工送审、批准和发布。</span></div>
      <CrudTable ref="table" title="机器人账号" entity-name="机器人" api-endpoint="/admin/bots" :columns="columns" :form-fields="[]" :show-create-button="false" :allow-batch-delete="false" :custom-actions="actions" @custom-action="edit($event.item)" />

      <AdminDrawer :visible="!!form" :title="form?.id ? '编辑机器人' : '创建机器人'" variant="modal" size="lg"
        :description="form?.id ? '管理机器人资料、外部接入和发布记录' : '先填写基本资料，保存后可配置 Workflow'"
        :busy="busy || retireVisible || workflowConfirmVisible" @update:visible="!$event && closeEditor()">
        <template v-if="form" #tabs>
          <div class="bot-editor-tabs" role="tablist" aria-label="机器人设置">
            <button v-for="tab in editorTabs" :id="'bot-tab-'+tab.key" :key="tab.key" type="button" role="tab"
              :aria-selected="activeTab===tab.key" :aria-controls="'bot-panel-'+tab.key" :tabindex="activeTab===tab.key ? 0 : -1"
              :class="{active:activeTab===tab.key}" @click="activeTab=tab.key" @keydown="tabKeydown($event,tab.key)">{{tab.label}}</button>
          </div>
        </template>
        <div v-if="form" class="bot-admin bot-detail">
          <p v-if="error" class="bot-error" role="alert">{{error}}</p>
          <p v-if="message" class="bot-editor-message" role="status">{{message}}</p>
          <section v-show="activeTab==='profile'" id="bot-panel-profile" role="tabpanel" aria-labelledby="bot-tab-profile">
            <form id="bot-profile-form" class="bot-form bot-profile-grid" @submit.prevent="save">
              <fieldset :disabled="busy || !!form.retired_at" class="bot-profile-fields">
                <label>昵称<input v-model="form.nickname" maxlength="100" required /></label>
                <label>默认帖子分类<DropdownSelect v-model="form.default_category_id" :disabled="busy || !!form.retired_at" :options="categories" placeholder="选择分类" /></label>
                <label class="bot-profile-full">简介<textarea v-model="form.bio" maxlength="2000" placeholder="介绍机器人的内容方向" /></label>
                <div v-if="form.id" class="bot-avatar-field bot-profile-full">
                  <img v-if="form.avatar" :src="form.avatar" alt="机器人头像" />
                  <div v-else class="bot-avatar-placeholder" aria-hidden="true">{{form.nickname?.slice(0,1)||'牛'}}</div>
                  <label>更换头像<input type="file" accept="image/png,image/jpeg,image/webp,image/gif" @change="avatar" /><span class="bot-muted">支持 PNG、JPG、WebP、GIF</span></label>
                </div>
                <div v-if="form.id" class="bot-publish-setting bot-profile-full">
                  <label class="bot-checkbox"><input v-model="form.enabled" type="checkbox" />允许审核通过后发布</label>
                  <p class="bot-muted">发布仍需人工批准，并遵守全局暂停与每日配额。</p>
                </div>
              </fieldset>
            </form>
            <div v-if="form.id && !form.retired_at" class="bot-editor-shortcut"><span class="bot-muted">准备新内容</span><RouterLink class="admin-btn" :to="'/admin/bot-drafts?bot_id='+form.id">创建内容草稿</RouterLink></div>
            <section v-if="form.id" class="bot-danger-zone"><div><h3>{{form.retired_at?'机器人已退役':'退役机器人'}}</h3><p class="bot-muted">停止后续提交与发布，保留历史帖子和操作记录。</p></div><button v-if="!form.retired_at" type="button" class="admin-btn bot-danger-button" :disabled="busy" @click="retireVisible=true">退役机器人</button></section>
          </section>
        <section v-if="form.id" v-show="activeTab==='workflows'" id="bot-panel-workflows" class="bot-editor-section" role="tabpanel" aria-labelledby="bot-tab-workflows">
          <h3>允许的 Workflow</h3>
          <p class="bot-muted">专用密钥只显示一次。撤销立即生效；轮换后旧密钥立即失效。</p>
          <form class="bot-workflow-form" @submit.prevent="createWorkflow"><label>Workflow ID<input v-model="workflowForm.workflow_id" maxlength="100" placeholder="daily-esports" required :disabled="busy||!!form.retired_at" /></label><label>显示名称<input v-model="workflowForm.label" maxlength="100" :disabled="busy||!!form.retired_at" /></label><button type="submit" class="admin-btn admin-btn--primary" :disabled="busy||!!form.retired_at">创建凭据</button></form>
          <p v-if="issuedSecret" role="status" class="bot-secret">新 API 密钥：<code>{{issuedSecret}}</code></p>
          <p v-if="!workflows.length" class="bot-muted">尚未配置 Workflow</p>
          <div v-else class="bot-log"><table><thead><tr><th>Workflow</th><th>前缀</th><th>状态</th><th>最近使用</th><th>操作</th></tr></thead><tbody><tr v-for="item in workflows" :key="item.id"><td>{{item.workflow_id}}<br /><span class="bot-muted">{{item.label}}</span></td><td><code>{{item.secret_prefix }}…</code></td><td>{{item.revoked_at?'已撤销':'启用'}}</td><td>{{time(item.last_used_at)}}</td><td><button v-if="!item.revoked_at" type="button" class="admin-btn" :disabled="busy||!!form.retired_at" @click="askWorkflow('rotate',item)">轮换</button><button v-if="!item.revoked_at" type="button" class="admin-btn" :disabled="busy||!!form.retired_at" @click="askWorkflow('revoke',item)">撤销</button></td></tr></tbody></table></div>
        </section>
        <section v-if="form.id" v-show="activeTab==='external'" id="bot-panel-external" class="bot-editor-section" role="tabpanel" aria-labelledby="bot-tab-external">
          <h3>最近外部内容提交</h3>
          <p v-if="!externalRequests.length" class="bot-muted">暂无外部提交</p>
          <div v-else class="bot-log"><table><thead><tr><th>Workflow / 外部 ID</th><th>草稿</th><th>请求次数</th><th>最近请求</th></tr></thead><tbody><tr v-for="item in externalRequests" :key="item.workflow_id+item.external_id"><td>{{item.workflow_id}} / {{item.external_id}}</td><td><RouterLink :to="'/admin/bot-drafts?draft_id='+item.draft_id">{{item.draft_id}}</RouterLink></td><td>{{item.request_count}}</td><td>{{time(item.last_requested_at)}}</td></tr></tbody></table></div>
        </section>
        <section v-if="form.id" v-show="activeTab==='history'" id="bot-panel-history" class="bot-editor-section" role="tabpanel" aria-labelledby="bot-tab-history"><h3>发布记录</h3><p v-if="!history.length" class="bot-muted">暂无发布记录</p><div class="bot-log"><table v-if="history.length"><thead><tr><th>帖子</th><th>发布人</th><th>发布时间</th></tr></thead><tbody><tr v-for="row in history" :key="row.id"><td><a :href="'/post?id='+row.post_id" target="_blank" rel="noopener">{{row.title||'帖子已删除'}}</a></td><td>{{row.published_by}}</td><td>{{row.published_at}}</td></tr></tbody></table></div>
          <nav v-if="historyPages>1" class="bot-pagination" aria-label="发布记录分页"><span class="bot-muted">第 {{historyPage}} / {{historyPages}} 页 · 共 {{historyTotal}} 条</span><button type="button" class="admin-btn" :disabled="historyLoading||historyPage<=1" @click="loadHistory(historyPage-1)">上一页</button><button type="button" class="admin-btn" :disabled="historyLoading||historyPage>=historyPages" @click="loadHistory(historyPage+1)">下一页</button></nav>
          <p v-if="historyLoading" class="bot-muted" role="status">正在读取发布记录…</p>
        </section>
        </div>
        <template v-if="form" #footer>
          <div class="bot-editor-footer"><span class="bot-muted">{{activeTab==='profile' ? (form.retired_at ? '已退役，仅供查看' : '修改资料后请保存') : '此页操作即时生效'}}<template v-if="activeTab!=='profile' && profileDirty"> · 基本资料有未保存修改</template></span><div><button type="button" class="admin-btn" :disabled="busy" @click="closeEditor">关闭</button><button v-if="activeTab==='profile' && !form.retired_at" type="submit" form="bot-profile-form" class="admin-btn admin-btn--primary" :disabled="busy">{{busy?'保存中…':form.id?'保存修改':'创建机器人'}}</button></div></div>
        </template>
      </AdminDrawer>

      <section class="bot-panel">
        <h3>最近操作记录</h3>
        <p v-if="!logs.length" class="bot-muted">暂无操作记录</p>
        <div v-else class="bot-log"><table><thead><tr><th>时间</th><th>管理员</th><th>操作</th><th>机器人 / 草稿</th></tr></thead><tbody><tr v-for="row in logs" :key="row.id"><td>{{row.created_at}}</td><td>{{row.admin_id}}</td><td>{{row.action}}</td><td>{{row.bot_id||'—'}} / {{row.draft_id||'—'}}</td></tr></tbody></table></div>
      </section>

      <AdminConfirmDialog v-model:visible="retireVisible" :loading="busy" title="退役机器人" message="退役后不再生成或发布，历史帖子和审计记录将保留。" confirm-text="退役机器人" danger @confirm="retire" />
      <AdminConfirmDialog v-model:visible="workflowConfirmVisible" :loading="busy" :danger="workflowPending?.action==='revoke'" :title="workflowPending?.action==='rotate'?'轮换 Workflow 密钥':'撤销 Workflow'" :message="workflowPending?.action==='rotate'?'旧密钥会立即失效，新密钥只展示一次。':'撤销后该 Workflow 不能再提交内容。'" :confirm-text="workflowPending?.action==='rotate'?'轮换':'撤销'" @confirm="confirmWorkflow" />
    </template>
  </section>
</template>
<script setup>
import {ref,computed,nextTick,onMounted} from 'vue'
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
const activeTab=ref('profile'),baseline=ref(''),historyPage=ref(1),historyPages=ref(1),historyTotal=ref(0),historyLoading=ref(false)
const editorTabs=computed(()=>form.value?.id ? [{key:'profile',label:'基本资料'},{key:'workflows',label:'Workflow 接入'},{key:'history',label:'发布记录'},{key:'external',label:'外部提交'}] : [{key:'profile',label:'基本资料'}])
const profileDirty=computed(()=>!!form.value && baseline.value!==JSON.stringify(form.value))
function tabKeydown(event,key){
  const keys=editorTabs.value.map(tab=>tab.key),index=keys.indexOf(key)
  if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return
  event.preventDefault();activeTab.value=event.key==='Home'?keys[0]:event.key==='End'?keys.at(-1):keys[(index+(event.key==='ArrowRight'?1:keys.length-1))%keys.length]
  nextTick(()=>document.getElementById('bot-tab-'+activeTab.value)?.focus())
}
function closeEditor(){if(busy.value)return;form.value=null;history.value=[];workflows.value=[];externalRequests.value=[];issuedSecret.value='';error.value='';message.value=''}
async function loadHistory(page){
  const botId=form.value?.id;if(!botId)return
  historyLoading.value=true;error.value=''
  try{const result=await botApi('get',`bots/${botId}/publications?page=${page}`);if(form.value?.id!==botId)return;history.value=result.data;historyPage.value=result.pagination?.page||page;historyPages.value=result.pagination?.pages||1;historyTotal.value=result.pagination?.total||0}catch(e){if(form.value?.id===botId)error.value=e.message}finally{historyLoading.value=false}
}
function edit(row){
  activeTab.value='profile';historyPage.value=1;historyPages.value=1;historyTotal.value=0;
  error.value='';message.value='';history.value=[];workflows.value=[];externalRequests.value=[];issuedSecret.value='';workflowForm.value={workflow_id:'',label:''}
  form.value=row?{...row,enabled:!!row.enabled}:{nickname:'',bio:'',default_category_id:null}
  baseline.value=JSON.stringify(form.value)
  if(row)Promise.all([loadHistory(1),botApi('get',`bots/${row.id}/workflows`),botApi('get',`bots/${row.id}/external-requests`)])
    .then(([,workflowResult,external])=>{if(form.value?.id!==row.id)return;workflows.value=workflowResult.data;externalRequests.value=external.data})
    .catch(e=>{error.value=e.message})
}
async function save(){
  if(busy.value || form.value?.retired_at)return
  busy.value=true;error.value='';message.value=''
  try{
    const payload={...form.value}
    const result=await botApi(form.value.id?'put':'post',form.value.id?`bots/${form.value.id}`:'bots',payload)
    if(!form.value.id)form.value={...form.value,id:result.id,enabled:false}
    baseline.value=JSON.stringify(form.value)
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
async function avatar(event){if(!event.target.files[0])return;busy.value=true;error.value='';try{form.value.avatar=await uploadBotImage(event.target.files[0])}catch(e){error.value=e.message}finally{busy.value=false;event.target.value=''}}
async function retire(){retireVisible.value=false;busy.value=true;try{await botApi('post',`bots/${form.value.id}/retire`,{});form.value=null;await table.value.refreshData()}catch(e){error.value=e.message}finally{busy.value=false}}
</script>

<style scoped>
.bot-editor-tabs { display:flex;flex-shrink:0;gap:6px;padding:10px 24px;overflow-x:auto;border-bottom:1px solid var(--border-color-primary); }
.bot-editor-tabs button { flex:0 0 auto;min-height:38px;padding:0 16px;border:1px solid transparent;border-radius:8px;background:transparent;color:var(--text-color-secondary);font:inherit;font-size:14px;cursor:pointer;white-space:nowrap; }
.bot-editor-tabs button.active { background:var(--bg-color-secondary);border-color:var(--border-color-primary);color:var(--text-color-primary);font-weight:600; }
.bot-editor-tabs button:focus-visible { outline:2px solid var(--admin-focus);outline-offset:2px; }
.bot-detail { min-width:0; }
.bot-detail :is(h3,p) { margin:0; }
.bot-detail .bot-error,.bot-editor-message { margin-bottom:16px;padding:12px 14px;border-radius:8px;font-size:14px;line-height:1.6; }
.bot-editor-message { background:var(--admin-success-soft);color:var(--admin-success); }
.bot-profile-fields { display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:20px;border:0;padding:0;margin:0;min-width:0; }
.bot-profile-fields:disabled { opacity:.65; }
.bot-profile-full { grid-column:1/-1; }
.bot-detail .bot-form { gap:0; }
.bot-detail textarea { min-height:100px; }
.bot-avatar-field { display:flex;align-items:center;gap:18px;padding:18px;border:1px solid var(--border-color-primary);border-radius:12px; }
.bot-avatar-field img,.bot-avatar-placeholder { width:76px;height:76px;border-radius:14px;object-fit:cover;flex-shrink:0; }
.bot-avatar-placeholder { display:grid;place-items:center;background:var(--bg-color-secondary);font-size:28px;color:var(--text-color-secondary); }
.bot-avatar-field label { min-width:0;flex:1; }
.bot-avatar-field input { max-width:100%;font-size:12px; }
.bot-publish-setting { display:grid;gap:8px;padding:16px 18px;border-radius:10px;background:var(--bg-color-secondary); }
.bot-editor-shortcut { display:flex;align-items:center;justify-content:space-between;gap:12px;margin-top:24px; }
.bot-editor-shortcut a { text-decoration:none; }
.bot-danger-zone { display:flex;justify-content:space-between;align-items:center;gap:20px;margin-top:28px;padding-top:20px;border-top:1px solid var(--border-color-primary); }
.bot-danger-zone h3 { font-size:14px;font-weight:600;margin-bottom:6px; }
.bot-detail .bot-danger-button { color:var(--admin-danger);border-color:color-mix(in srgb,var(--admin-danger) 35%,transparent); }
.bot-editor-section { display:grid;gap:18px; }
.bot-editor-section h3 { font-size:16px; }
.bot-workflow-form { display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr) auto;gap:12px;align-items:end;padding:18px;border:1px solid var(--border-color-primary);border-radius:12px; }
.bot-workflow-form .admin-btn { min-height:40px; }
.bot-detail .bot-log { max-width:100%; }
.bot-detail table { min-width:580px; }
.bot-detail th { background:var(--bg-color-secondary);white-space:nowrap;font-weight:500;color:var(--text-color-secondary); }
.bot-detail td { vertical-align:middle;line-height:1.6;overflow-wrap:anywhere; }
.bot-detail td:last-child { white-space:nowrap; }
.bot-detail td .admin-btn + .admin-btn { margin-left:6px; }
.bot-pagination { display:flex;align-items:center;justify-content:flex-end;gap:8px;flex-wrap:wrap; }
.bot-pagination span { margin-right:auto; }
.bot-editor-footer { width:100%;display:flex;align-items:center;justify-content:space-between;gap:12px; }
.bot-editor-footer > div { display:flex;gap:10px;flex-shrink:0; }
.bot-detail .bot-secret { overflow-wrap:anywhere; }
@media(max-width:640px) {
  .bot-editor-tabs { padding:8px 16px;gap:2px; }
  .bot-editor-tabs button { min-height:44px;padding:0 12px;font-size:13px; }
  .bot-profile-fields { grid-template-columns:minmax(0,1fr);gap:16px; }
  .bot-avatar-field { padding:12px;gap:12px; }
  .bot-avatar-field img,.bot-avatar-placeholder { width:60px;height:60px; }
  .bot-workflow-form { grid-template-columns:minmax(0,1fr);padding:14px; }
  .bot-danger-zone { align-items:flex-start;flex-direction:column;gap:12px; }
  .bot-editor-footer { flex-wrap:wrap; }
  .bot-editor-footer > span { font-size:12px; }
  .bot-editor-footer > div { margin-left:auto; }
}
</style>
