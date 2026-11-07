// SPDX-License-Identifier: AGPL-3.0-or-later
const {randomBytes,randomUUID,createHash} = require('node:crypto');
const {transaction,mediaKey,canonicalJSON} = require('./publication.cjs');
const digest = value => createHash('sha256').update(canonicalJSON(value)).digest('hex');
const parse = value => typeof value === 'string' ? JSON.parse(value) : value;
const workflowId = value => { if(typeof value!=='string'||!/^[A-Za-z0-9_.:-]{1,100}$/.test(value)) fail(400,'workflow_id 无效'); return value; };
const secretHash = value => createHash('sha256').update(value).digest('hex');
function newWorkflowSecret(){const value='n8n_'+randomBytes(32).toString('base64url');return {value,hash:secretHash(value),prefix:value.slice(0,12)};}
function fail(code,message) { const error = new Error(message); error.code = code; throw error; }
function id(value) { if (!/^[1-9]\d{0,18}$/.test(String(value))) fail(400,'无效的标识'); return String(value); }
function expected(draft,revision) { if (!revision || revision !== draft.revision_id) fail(409,'草稿版本已变化，请刷新后重试'); }
function createBots({pool,publication,moderation,authority,env=process.env}) {
  async function authorize(db,actor,action='read') {
    if (actor?.kind !== 'admin' || !actor.token) fail(403,'请使用受信任的主站管理账号');
    const [rows] = await db.execute(`SELECT a.id,ns.main_id FROM admin_sessions s
      JOIN admin a ON a.id=s.admin_id JOIN niuren_sessions ns ON ns.token_hash=SHA2(s.token,256)
      JOIN niuren_accounts na ON na.main_id=ns.main_id JOIN users u ON u.id=na.user_id
      LEFT JOIN niuren_bot_accounts bot ON bot.user_id=u.id
      WHERE s.admin_id=? AND s.token=? AND s.is_active=1 AND s.expires_at>NOW() AND u.is_active=1 AND bot.id IS NULL
      AND a.username=CONCAT('niu_sso_',LEFT(SHA2(ns.main_id,256),32)) FOR UPDATE`, [id(actor.id),actor.token]);
    const allowed = (env.COMMUNITY_ADMIN_MAIN_IDS || '').split(',').map(v=>v.trim()).filter(Boolean);
    if (rows.length !== 1 || !allowed.includes(rows[0].main_id)) fail(403,'仅受信任的主站管理员可使用机器人管理');
    if (!['read','accounts','drafts','review','publish','settings'].includes(action)) fail(403,'没有此操作权限');
  }
  async function log(db,actor,action,botId=null,draftId=null,revision=null,detail=null) {
    await db.execute('INSERT INTO niuren_admin_audit_log (admin_id,action,bot_id,draft_id,revision_id,detail) VALUES (?,?,?,?,?,?)', [actor.id,action,botId,draftId,revision,JSON.stringify(detail)]);
  }
  async function account(db,botId) {
    const [[bot]] = await db.execute('SELECT * FROM niuren_bot_accounts WHERE id=? FOR UPDATE',[id(botId)]);
    if (!bot) fail(404,'机器人不存在');
    return bot;
  }
  async function draft(db,draftId,revision) {
    const [[row]] = await db.execute('SELECT * FROM niuren_bot_drafts WHERE id=? FOR UPDATE',[id(draftId)]);
    if (!row) fail(404,'草稿不存在');
    if (revision !== undefined) expected(row,revision);
    const [[current]] = await db.execute('SELECT * FROM niuren_bot_draft_revisions WHERE revision_id=? FOR UPDATE',[row.revision_id]);
    if (!current) fail(409,'草稿版本不存在');
    return {...row,body:parse(current.body),current};
  }
  async function bindMedia(db,actor,botId,body) {
    const references = [...(Array.isArray(body.images) ? body.images : []),...Array.from((body.content || '').matchAll(/<img\b[^>]*src="([^"]+)"[^>]*>/gi),m=>m[1])];
    for (const value of [...new Set(references)].sort()) {
      const key = mediaKey(value,'images',env);
      const [[media]] = await db.execute('SELECT content_type,retired_at FROM niuren_media WHERE media_key=? FOR UPDATE',[key]);
      if (!media || media.retired_at || !media.content_type.startsWith('image/')) fail(400,'媒体未登记或不可用');
      const [[bound]] = await db.execute('SELECT registered_by FROM niuren_bot_media WHERE bot_id=? AND media_key=? FOR UPDATE',[botId,key]);
      if (bound) continue;
      const [[owner]] = await db.execute('SELECT actor_kind,actor_id FROM niuren_media_owners WHERE media_key=? FOR UPDATE',[key]);
      if (!owner || owner.actor_kind !== 'admin' || String(owner.actor_id) !== String(actor.id)) fail(403,'只能登记自己上传或已授权给该机器人的媒体');
      await db.execute('INSERT INTO niuren_bot_media (bot_id,media_key,registered_by) VALUES (?,?,?)',[botId,key,actor.id]);
      await log(db,actor,'bot.media.register',botId,null,null,{media_key:key});
    }
  }
  async function normalize(db,actor,bot,input,previous=null,submitted=false) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) fail(400,'草稿内容无效');
    const body = {...(previous || {}),...input};
    body.category_id ??= bot.default_category_id;
    if (Number(body.type || 1) !== 1 || body.video || body.video_url) fail(400,'V1-B 仅支持图文草稿，视频尚无可用安全检测');
    if (typeof body.content !== 'string' && body.content !== undefined) fail(400,'正文无效');
    await bindMedia(db,actor,bot.id,body);
    const cap = authority.issue(db,{botId:String(bot.id),userId:String(bot.user_id),adminId:String(actor.id),phase:'draft',
      sanitized:previous && (input.content === undefined || input.content === previous.content)});
    try {
    const normalized = await publication.prepareInTransaction(db,cap,{...body,type:1,status:submitted?2:1});
    return {title:normalized.title,content:normalized.content,category_id:normalized.category,type:1,tags:normalized.tags,
      images:normalized.imageRows.map(i=>i.image_url),imageDescriptions:Object.fromEntries(normalized.imageRows.map(i=>[i.image_url,i.description]))};
    } finally { authority.revoke(cap); }
  }
  async function createAccount(actor,input) {
    return transaction(pool,async db=>{
      await authorize(db,actor,'accounts');
      const nickname = input.nickname;
      if (typeof nickname !== 'string' || !nickname.trim() || nickname.length>100) fail(400,'请输入有效昵称（最多100字）');
      const bio=input.bio ?? '';
      if (typeof bio !== 'string' || bio.length>2000) fail(400,'简介最多2000字');
      const category=input.default_category_id || null;
      if (category) {const [[row]]=await db.execute('SELECT id FROM categories WHERE id=? AND is_enabled=1 FOR SHARE',[id(category)]);if(!row)fail(400,'分类不存在或已停用')}
      const [created]=await db.execute('INSERT INTO users (user_id,nickname,bio,password,email,verified) VALUES (?,?,?,NULL,NULL,0)', ['niu_bot_'+randomUUID().replaceAll('-',''),nickname.trim(),bio]);
      const [bot]=await db.execute('INSERT INTO niuren_bot_accounts (user_id,default_category_id,enabled,created_by) VALUES (?,?,0,?)',[created.insertId,category,actor.id]);
      await log(db,actor,'bot.create',bot.insertId);
      return {id:bot.insertId,user_id:created.insertId,enabled:0};
    });
  }
  async function updateAccount(actor,botId,input) {
    return transaction(pool,async db=>{
      await authorize(db,actor,'accounts');const bot=await account(db,botId);
      if(bot.retired_at)fail(409,'机器人已退役');
      const [[user]]=await db.execute('SELECT nickname,bio,avatar FROM users WHERE id=? FOR UPDATE',[bot.user_id]);
      const nickname=input.nickname ?? user.nickname,bio=input.bio ?? user.bio;
      if(typeof nickname!=='string'||!nickname.trim()||nickname.length>100||typeof bio!=='string'||bio.length>2000)fail(400,'昵称或简介无效');
      const category=input.default_category_id === undefined ? bot.default_category_id : input.default_category_id || null;
      if(category){const [[cat]]=await db.execute('SELECT id FROM categories WHERE id=? AND is_enabled=1 FOR SHARE',[id(category)]);if(!cat)fail(400,'分类不存在或已停用')}
      const avatar=input.avatar === undefined ? user.avatar : input.avatar || null;
      if(avatar && avatar!==user.avatar) await bindMedia(db,actor,bot.id,{images:[avatar]});
      if(input.enabled!==undefined && typeof input.enabled!=='boolean')fail(400,'启停状态无效');
      const enabled=input.enabled===undefined?Number(bot.enabled):Number(input.enabled);
      await db.execute('UPDATE users SET nickname=?,bio=?,avatar=? WHERE id=?',[nickname.trim(),bio,avatar,bot.user_id]);
      await db.execute('UPDATE niuren_bot_accounts SET default_category_id=?,enabled=?,last_error=NULL WHERE id=?',[category,enabled,bot.id]);
      await log(db,actor,input.enabled===undefined?'bot.update':enabled?'bot.enable':'bot.disable',bot.id);
      return {id:bot.id,enabled};
    });
  }
  async function retire(actor,botId) {
    return transaction(pool,async db=>{await authorize(db,actor,'accounts');const bot=await account(db,botId);
      if(!bot.retired_at){await db.execute('UPDATE niuren_bot_accounts SET enabled=0,retired_at=UTC_TIMESTAMP() WHERE id=?',[bot.id]);
        await db.execute("UPDATE niuren_bot_drafts SET status='paused',last_error='机器人已退役' WHERE bot_id=? AND status NOT IN ('published','superseded')",[bot.id]);await db.execute("UPDATE niuren_bot_draft_revisions r JOIN niuren_bot_drafts d ON d.revision_id=r.revision_id SET r.status='paused' WHERE d.bot_id=? AND d.status='paused'",[bot.id]);await log(db,actor,'bot.retire',bot.id)}return {id:bot.id,retired:true};});
  }
  async function createWorkflow(actor,botId,input){
    return transaction(pool,async db=>{
      await authorize(db,actor,'accounts');const bot=await account(db,botId);
      if(bot.retired_at)fail(409,'机器人已退役');
      const workflow=workflowId(input?.workflow_id);
      const label=typeof input?.label==='string'&&input.label.trim()?input.label.trim():workflow;
      if(label.length>100)fail(400,'Workflow 名称最多100字');
      const [[duplicate]]=await db.execute('SELECT id FROM niuren_bot_workflows WHERE workflow_id=? FOR UPDATE',[workflow]);
      if(duplicate)fail(409,'该 Workflow 已绑定');
      const secret=newWorkflowSecret();
      const [created]=await db.execute('INSERT INTO niuren_bot_workflows (workflow_id,bot_id,label,secret_hash,secret_prefix,created_by) VALUES (?,?,?,?,?,?)',
        [workflow,bot.id,label,secret.hash,secret.prefix,actor.id]);
      await log(db,actor,'workflow.create',bot.id,null,null,{workflow_id:workflow,workflow_row_id:created.insertId});
      return {id:created.insertId,workflow_id:workflow,bot_id:bot.id,label,secret_prefix:secret.prefix,enabled:1,api_key:secret.value};
    });
  }
  async function rotateWorkflow(actor,workflowRowId){
    return transaction(pool,async db=>{
      await authorize(db,actor,'accounts');
      const [[row]]=await db.execute('SELECT * FROM niuren_bot_workflows WHERE id=? FOR UPDATE',[id(workflowRowId)]);
      if(!row)fail(404,'Workflow 不存在');
      if(row.revoked_at||!row.enabled)fail(409,'已撤销的 Workflow 不能轮换');
      const secret=newWorkflowSecret();
      await db.execute("UPDATE niuren_bot_workflows SET secret_hash=?,secret_prefix=?,updated_at=UTC_TIMESTAMP(3) WHERE id=?",[secret.hash,secret.prefix,row.id]);
      await log(db,actor,'workflow.rotate',row.bot_id,null,null,{workflow_id:row.workflow_id,workflow_row_id:row.id});
      return {id:row.id,workflow_id:row.workflow_id,bot_id:row.bot_id,label:row.label,secret_prefix:secret.prefix,enabled:1,api_key:secret.value};
    });
  }
  async function revokeWorkflow(actor,workflowRowId){
    return transaction(pool,async db=>{
      await authorize(db,actor,'accounts');
      const [[row]]=await db.execute('SELECT * FROM niuren_bot_workflows WHERE id=? FOR UPDATE',[id(workflowRowId)]);
      if(!row)fail(404,'Workflow 不存在');
      if(!row.revoked_at)await db.execute("UPDATE niuren_bot_workflows SET enabled=0,revoked_at=UTC_TIMESTAMP(3),updated_at=UTC_TIMESTAMP(3) WHERE id=?",[row.id]);
      await log(db,actor,'workflow.revoke',row.bot_id,null,null,{workflow_id:row.workflow_id,workflow_row_id:row.id});
      return {id:row.id,workflow_id:row.workflow_id,bot_id:row.bot_id,revoked:true};
    });
  }
  async function saveDraftCore(db,actor,input,draftId=null,{authorized=false,external=false,metadata=null}={}){
      if(!authorized)await authorize(db,actor,'drafts');const old=draftId?await draft(db,draftId,input.revision_id):null;
      if(old&&['published','publishing','superseded'].includes(old.status))fail(409,'该草稿不可修改，请另建草稿');
      const bot=await account(db,old?.bot_id ?? input.bot_id);if(bot.retired_at)fail(409,'机器人已退役');
      if(old&&input.bot_id!==undefined&&String(input.bot_id)!==String(bot.id))fail(400,'不能更换草稿所属机器人');
      const body=await normalize(db,actor,bot,input.body || {},old?.body);
      const revision=randomUUID();
      if(!old){const [created]=await db.execute("INSERT INTO niuren_bot_drafts (bot_id,revision_id,status,created_by) VALUES (?,?,'draft',?)",[bot.id,revision,actor.id]);draftId=String(created.insertId)}
      else {await db.execute("UPDATE niuren_bot_draft_revisions SET superseded_at=UTC_TIMESTAMP(),status='superseded' WHERE revision_id=?",[old.revision_id]);
        await log(db,actor,'draft.superseded',bot.id,draftId,old.revision_id);
        await db.execute("UPDATE niuren_bot_drafts SET revision_id=?,status='draft',reviewed_by=NULL,last_error=NULL WHERE id=?",[revision,draftId]);}
      await db.execute('INSERT INTO niuren_bot_draft_revisions (revision_id,draft_id,title,content,category_id,body,content_hash,created_by) VALUES (?,?,?,?,?,?,?,?)', [revision,draftId,body.title,body.content,body.category_id,JSON.stringify(body),digest(body),actor.id]);
      await log(db,actor,external?'draft.external_create':old?'draft.edit':'draft.create',bot.id,draftId,revision,metadata);
      return {id:draftId,revision_id:revision,status:'draft',bot_id:bot.id};
  }
  async function saveDraft(actor,input,draftId=null,connection=null) {
    return connection?saveDraftCore(connection,actor,input,draftId):transaction(pool,db=>saveDraftCore(db,actor,input,draftId));
  }
  async function createExternalDraftInTransaction(db,botId,body,metadata){
    const bot=await account(db,botId);
    if(!bot.enabled||bot.retired_at)fail(409,'机器人未启用或已退役');
    const actor={kind:'admin',id:String(bot.created_by)};
    return saveDraftCore(db,actor,{bot_id:bot.id,body},null,{authorized:true,external:true,metadata});
  }
  async function bindExternalMediaInTransaction(db,botId,mediaKey,metadata){
    const bot=await account(db,botId);
    if(!bot.enabled||bot.retired_at)fail(409,'机器人未启用或已退役');
    const actor={kind:'admin',id:String(bot.created_by)};
    await bindMedia(db,actor,bot.id,{images:[new URL('/api/files/'+mediaKey,env.COMMUNITY_URL).href]});
    await log(db,actor,'draft.external_media',bot.id,null,null,metadata);
  }
  async function startSubmitInTransaction(db,actor,draftId,revision) {
    await authorize(db,actor,'drafts');const row=await draft(db,draftId,revision);
      if(!['draft','awaiting_review'].includes(row.status))fail(409,'请先保存新的草稿版本');
      const bot=await account(db,row.bot_id);if(bot.retired_at)fail(409,'机器人已退役');
      const body=await normalize(db,actor,bot,{},row.body,true);
      if(digest(body)!==row.current.content_hash)fail(409,'内容校验不一致，请重新保存');
      await db.execute("UPDATE niuren_bot_drafts SET status='awaiting_review',last_error=NULL WHERE id=?",[row.id]);
      await db.execute("UPDATE niuren_bot_draft_revisions SET status='awaiting_review' WHERE revision_id=?",[revision]);
      await log(db,actor,'draft.submit',bot.id,row.id,revision);
      return {body,userId:String(bot.user_id),botId:bot.id};
  }
  async function finishSubmitInTransaction(db,actor,draftId,revision,safety) {
    const [[owner]] = await db.execute('SELECT bot_id FROM niuren_bot_drafts WHERE id=?',[draftId]);
    const work={botId:owner?.bot_id};
    await authorize(db,actor,'drafts');const row=await draft(db,draftId,revision);
      if(row.status!=='awaiting_review')fail(409,'草稿已由其他管理员处理');
      await db.execute('UPDATE niuren_bot_draft_revisions SET safety_result=?,safety_hash=?,policy_hash=?,safety_checked_at=UTC_TIMESTAMP() WHERE revision_id=?',[JSON.stringify(safety.result),safety.hash,safety.policyHash,revision]);
      await log(db,actor,'draft.safety',work.botId,row.id,revision,{reason:safety.result.reason});
      return {id:row.id,revision_id:revision,status:row.status,safety:safety.result};
  }
  async function submit(actor,draftId,revision) {
    const work=await transaction(pool,db=>startSubmitInTransaction(db,actor,draftId,revision));
    let safety;
    try{safety=await moderation.checkDraft(work.body,work.userId,revision)}catch{safety={result:{reason:'safety_unavailable',checks:[]},hash:null,policyHash:moderation.config.policyHash}}
    return transaction(pool,db=>finishSubmitInTransaction(db,actor,draftId,revision,safety));
  }
  async function clean(db,row,bot) {
    if(parse(row.current.safety_result)?.reason!=='clean' || !(await moderation.verifyDraft(db,row.body,String(bot.user_id),row.current.safety_hash,row.current.policy_hash)))fail(409,'当前版本未通过必需的图文安全检测，请重新保存并送审');
  }
  async function approvedEvidence(db,row,bot,review) {
    if (review.manual_override) {
      if (!review.remark?.trim() || !(await moderation.verifyDraft(db,row.body,String(bot.user_id),review.evidence_hash,review.policy_hash,{manual:true})))
        fail(409,'人工批准后内容、媒体或策略已变化，请保存新版本并重新审批');
    } else await clean(db,row,bot);
  }
  async function review(actor,draftId,revision,decision,remark='',manualOverride=false) {
    if(!['approved','rejected'].includes(decision)||typeof remark!=='string'||remark.length>500)fail(400,'审核参数无效');
    if(typeof manualOverride!=='boolean'||(manualOverride&&decision!=='approved'))fail(400,'人工审批参数无效');
    if(manualOverride&&!remark.trim())fail(400,'请填写人工审批原因');
    return transaction(pool,async db=>{await authorize(db,actor,'review');const row=await draft(db,draftId,revision);const bot=await account(db,row.bot_id);
      if(row.status===decision)return {id:row.id,revision_id:revision,status:decision};
      if(row.status!=='awaiting_review'&&!(manualOverride&&row.status==='draft'))fail(409,'草稿不在待审核状态');
      if(bot.retired_at)fail(409,'机器人已退役');
      let evidence=null;
      if(decision==='approved') {
        const body=await normalize(db,actor,bot,{},row.body,true);
        if(digest(body)!==row.current.content_hash)fail(409,'草稿内容已变化，请重新保存');
        if(manualOverride) {
          evidence=await moderation.draftEvidence(db,row.body,String(bot.user_id));
          await approvedEvidence(db,row,bot,{manual_override:1,remark,evidence_hash:evidence.hash,policy_hash:moderation.config.policyHash});
        } else await clean(db,row,bot);
      }
      await db.execute('INSERT INTO niuren_bot_reviews (draft_id,revision_id,decision,reviewed_by,remark,manual_override,evidence_hash,policy_hash) VALUES (?,?,?,?,?,?,?,?)',[row.id,revision,decision,actor.id,remark,Number(manualOverride),evidence?.hash||null,evidence?moderation.config.policyHash:null]);
      await db.execute('UPDATE niuren_bot_drafts SET status=?,reviewed_by=?,last_error=NULL WHERE id=?',[decision,actor.id,row.id]);
      await db.execute('UPDATE niuren_bot_draft_revisions SET status=? WHERE revision_id=?',[decision,revision]);
      await log(db,actor,manualOverride?'draft.manual_approved':'draft.'+decision,bot.id,row.id,revision,{remark,manual_override:manualOverride,safety_result:parse(row.current.safety_result),evidence_hash:evidence?.hash||null});return {id:row.id,revision_id:revision,status:decision};});
  }
  async function resume(actor,draftId,revision) {
    return transaction(pool,async db=>{await authorize(db,actor,'review');const row=await draft(db,draftId,revision);
      if(!['failed','paused'].includes(row.status))fail(409,'只有失败或暂停草稿可以恢复');
      const [[review]]=await db.execute("SELECT * FROM niuren_bot_reviews WHERE revision_id=? AND decision='approved'",[revision]);
      const bot=await account(db,row.bot_id);if(!review||bot.retired_at)fail(409,'请修改并重新审核');await approvedEvidence(db,row,bot,review);
      await db.execute("UPDATE niuren_bot_drafts SET status='approved',last_error=NULL WHERE id=?",[row.id]);await db.execute("UPDATE niuren_bot_draft_revisions SET status='approved' WHERE revision_id=?",[revision]);await log(db,actor,'draft.resume',bot.id,row.id,revision);return {status:'approved'};});
  }
  async function publish(actor,draftId,revision) {
    try{return await transaction(pool,async db=>{
      // First lock is shared with pause/settings updates: no new publication commits after pause commits.
      const [[settings]]=await db.execute('SELECT * FROM niuren_bot_settings WHERE id=1 FOR UPDATE');
      await authorize(db,actor,'publish');const row=await draft(db,draftId,revision);const bot=await account(db,row.bot_id);
      const [[existing]]=await db.execute('SELECT post_id FROM niuren_bot_publications WHERE draft_id=?',[row.id]);
      if(existing)return {id:row.id,status:'published',post_id:existing.post_id};
      if(settings.pause_all||!bot.enabled||bot.retired_at)fail(423,'全局暂停或机器人停用，发布已暂停');
      if(row.status!=='approved')fail(409,'仅当前版本审核通过后才能发布');
      const [[review]]=await db.execute("SELECT * FROM niuren_bot_reviews WHERE revision_id=? AND decision='approved'",[revision]);
      if(!review||String(review.reviewed_by)!==String(row.reviewed_by))fail(409,'缺少当前版本的批准记录');
      const normalized=await normalize(db,actor,bot,{},row.body,true);if(digest(normalized)!==row.current.content_hash)fail(409,'草稿内容已变化');
      await approvedEvidence(db,row,bot,review);
      const [[day]]=await db.execute("SELECT DATE_FORMAT(DATE_ADD(UTC_TIMESTAMP(),INTERVAL 8 HOUR),'%Y-%m-%d') AS day");
      const [[counts]]=await db.execute('SELECT COUNT(*) AS total,COALESCE(SUM(bot_id=?),0) AS per_bot FROM niuren_bot_publications WHERE quota_day=?',[bot.id,day.day]);
      if(counts.total>=settings.daily_publish_limit||counts.per_bot>=settings.max_posts_per_bot_per_day)fail(429,'今日发布配额已用完');
      await db.execute("UPDATE niuren_bot_drafts SET status='publishing',last_error=NULL WHERE id=?",[row.id]);
      await db.execute("UPDATE niuren_bot_draft_revisions SET status='publishing' WHERE revision_id=?",[revision]);
      const cap=authority.issue(db,{botId:String(bot.id),userId:String(bot.user_id),adminId:String(actor.id),phase:'publish',sanitized:true});
      const key='bot:'+row.id+':'+revision;
      let result;
      try { result=await publication.createInTransaction(db,cap,{...row.body,status:0},key); } finally { authority.revoke(cap); }
      await db.execute('INSERT INTO niuren_bot_publications (bot_id,draft_id,revision_id,post_id,idempotency_key,quota_day,published_by,published_at) VALUES (?,?,?,?,?,?,?,UTC_TIMESTAMP())',[bot.id,row.id,revision,result.data.id,key,day.day,actor.id]);
      // Final current read under the same settings lock; settings cannot race the commit.
      const [[final]]=await db.execute('SELECT pause_all FROM niuren_bot_settings WHERE id=1 FOR UPDATE');if(final.pause_all)fail(423,'全局发布已暂停');
      await db.execute("UPDATE niuren_bot_drafts SET status='published',last_error=NULL WHERE id=?",[row.id]);
      await db.execute("UPDATE niuren_bot_draft_revisions SET status='published' WHERE revision_id=?",[revision]);
      await log(db,actor,'draft.publish',bot.id,row.id,revision,{post_id:result.data.id,reviewed_by:row.reviewed_by,manual_override:!!review.manual_override});
      return {id:row.id,status:'published',post_id:result.data.id};
    })}catch(error){
      // The post transaction has rolled back. Record a resumable state without resurrecting edits/publications.
      if([423,429,500,503].includes(Number(error.code))||typeof error.code!=='number'){
        await transaction(pool,async db=>{await authorize(db,actor,'publish');const row=await draft(db,draftId,revision);
          if(row.status!=='approved')return;const status=[423,429].includes(error.code)?'paused':'failed';
          await db.execute('UPDATE niuren_bot_drafts SET status=?,last_error=? WHERE id=?',[status,status==='failed'?'发布事务失败，请检查后手动恢复':error.message,row.id]);
          await db.execute('UPDATE niuren_bot_draft_revisions SET status=? WHERE revision_id=?',[status,revision]);
          await log(db,actor,'draft.'+status,row.bot_id,row.id,revision);
        }).catch(()=>{});
      }
      throw error;
    }
  }
  async function settings(actor,input) {
    return transaction(pool,async db=>{const [[current]]=await db.execute('SELECT * FROM niuren_bot_settings WHERE id=1 FOR UPDATE');await authorize(db,actor,input?'settings':'read');
      if(!input)return {...current,pause_all:!!current.pause_all,pause_auto_publish:!!current.pause_auto_publish,default_review_required:!!current.default_review_required};
      if(input.pause_auto_publish!==true||input.default_review_required!==true)fail(400,'V1-B 仅允许人工审核发布');
      if(typeof input.pause_all!=='boolean')fail(400,'暂停设置无效');
      for(const key of ['daily_publish_limit','max_posts_per_bot_per_day'])if(!Number.isInteger(input[key])||input[key]<0||input[key]>10000)fail(400,'发布配额须为0–10000的整数');
      if(Number(input.version)!==Number(current.version))fail(409,'设置已变化，请刷新');
      await db.execute('UPDATE niuren_bot_settings SET pause_all=?,pause_auto_publish=1,default_review_required=1,daily_publish_limit=?,max_posts_per_bot_per_day=?,updated_by=?,version=version+1 WHERE id=1',[Number(input.pause_all),input.daily_publish_limit,input.max_posts_per_bot_per_day,actor.id]);
      await log(db,actor,input.pause_all?'settings.pause':'settings.update',null,null,null,{pause_all:input.pause_all,daily_publish_limit:input.daily_publish_limit,max_posts_per_bot_per_day:input.max_posts_per_bot_per_day});return {...input,version:current.version+1};});
  }
  async function read(actor,kind,target=null,page=1) {
    page=Math.max(1,Math.min(100000,Number.parseInt(page)||1));const offset=(page-1)*30;
    async function list(db,table,data,where='',values=[]) {const [[count]]=await db.execute('SELECT COUNT(*) AS total FROM '+table+where,values);return {data,pagination:{page,limit:30,total:count.total,pages:Math.ceil(count.total/30)}}}
    return transaction(pool,async db=>{await authorize(db,actor);
      if(kind==='accounts'){const [rows]=await db.execute(`SELECT b.*,u.nickname,u.avatar,u.bio,u.user_id AS public_id,
        (SELECT COUNT(*) FROM niuren_bot_workflows w WHERE w.bot_id=b.id AND w.enabled=1 AND w.revoked_at IS NULL) AS workflow_count,
        (SELECT x.external_id FROM niuren_bot_external_requests x JOIN niuren_bot_workflows w ON w.workflow_id=x.workflow_id WHERE w.bot_id=b.id ORDER BY x.last_requested_at DESC LIMIT 1) AS last_external_id,
        (SELECT x.workflow_id FROM niuren_bot_external_requests x JOIN niuren_bot_workflows w ON w.workflow_id=x.workflow_id WHERE w.bot_id=b.id ORDER BY x.last_requested_at DESC LIMIT 1) AS last_external_workflow,
        (SELECT x.draft_id FROM niuren_bot_external_requests x JOIN niuren_bot_workflows w ON w.workflow_id=x.workflow_id WHERE w.bot_id=b.id ORDER BY x.last_requested_at DESC LIMIT 1) AS last_external_draft_id,
        (SELECT DATE_FORMAT(x.last_requested_at,'%Y-%m-%dT%H:%i:%s.%fZ') FROM niuren_bot_external_requests x JOIN niuren_bot_workflows w ON w.workflow_id=x.workflow_id WHERE w.bot_id=b.id ORDER BY x.last_requested_at DESC LIMIT 1) AS last_external_at
        FROM niuren_bot_accounts b JOIN users u ON u.id=b.user_id
        ORDER BY b.id DESC LIMIT 30 OFFSET ${offset}`);return list(db,'niuren_bot_accounts',rows)}
      if(kind==='options'){const [bots]=await db.execute('SELECT b.id,b.enabled,u.nickname,u.avatar,u.user_id AS public_id FROM niuren_bot_accounts b JOIN users u ON u.id=b.user_id WHERE b.retired_at IS NULL ORDER BY b.id');const [categories]=await db.execute('SELECT id,name,is_enabled FROM categories WHERE is_enabled=1 ORDER BY id');return {bots,categories,manual_only:true}}
      if(kind==='workflows'){const [rows]=await db.execute(`SELECT id,workflow_id,bot_id,label,secret_prefix,enabled,revoked_at,
        DATE_FORMAT(last_used_at,'%Y-%m-%dT%H:%i:%s.%fZ') AS last_used_at,
        DATE_FORMAT(created_at,'%Y-%m-%dT%H:%i:%s.%fZ') AS created_at
        FROM niuren_bot_workflows WHERE bot_id=? ORDER BY id DESC`,[id(target)]);return {data:rows}}
      if(kind==='externalRequests'){const [rows]=await db.execute(`SELECT er.workflow_id,er.external_id,er.draft_id,er.request_count,
        er.source_ip,er.user_agent,DATE_FORMAT(er.created_at,'%Y-%m-%dT%H:%i:%s.%fZ') AS created_at,
        DATE_FORMAT(er.last_requested_at,'%Y-%m-%dT%H:%i:%s.%fZ') AS last_requested_at
        FROM niuren_bot_external_requests er JOIN niuren_bot_workflows w ON w.workflow_id=er.workflow_id
        WHERE w.bot_id=? ORDER BY er.last_requested_at DESC LIMIT 30`,[id(target)]);return {data:rows}}
      if(kind==='drafts'){const [rows]=await db.execute(`SELECT d.*,r.title,u.nickname FROM niuren_bot_drafts d JOIN niuren_bot_draft_revisions r ON r.revision_id=d.revision_id JOIN niuren_bot_accounts b ON b.id=d.bot_id JOIN users u ON u.id=b.user_id ORDER BY d.id DESC LIMIT 30 OFFSET ${offset}`);return list(db,'niuren_bot_drafts',rows)}
      if(kind==='draft'){const row=await draft(db,target);const [[published]]=await db.execute('SELECT post_id FROM niuren_bot_publications WHERE draft_id=?',[row.id]);const [versions]=await db.execute('SELECT revision_id,title,content,category_id,body,status,created_by,created_at,superseded_at FROM niuren_bot_draft_revisions WHERE draft_id=? ORDER BY created_at DESC,revision_id DESC',[id(target)]);const [reviews]=await db.execute('SELECT revision_id,decision,reviewed_by,remark,manual_override,created_at FROM niuren_bot_reviews WHERE draft_id=? ORDER BY id DESC',[target]);return {...row,post_id:published?.post_id,current:{...row.current,safety_result:parse(row.current.safety_result)},versions:versions.map(v=>({...v,body:parse(v.body)})),reviews}}
      if(kind==='publications'){const [rows]=await db.execute(`SELECT bp.*,p.title,p.status AS post_status FROM niuren_bot_publications bp LEFT JOIN posts p ON p.id=bp.post_id WHERE bp.bot_id=? ORDER BY bp.id DESC LIMIT 30 OFFSET ${offset}`,[id(target)]);return list(db,'niuren_bot_publications',rows,' WHERE bot_id=?',[id(target)])}
      if(kind==='audit'){const [rows]=await db.execute(`SELECT * FROM niuren_admin_audit_log ORDER BY id DESC LIMIT 30 OFFSET ${offset}`);return list(db,'niuren_admin_audit_log',rows)}
      fail(404,'不存在的查询');
    });
  }
  async function ownerInTransaction(db,adminId) {
    const [rows]=await db.execute(`SELECT na.main_id FROM admin a
      JOIN niuren_accounts na ON a.username=CONCAT('niu_sso_',LEFT(SHA2(na.main_id,256),32))
      JOIN users u ON u.id=na.user_id LEFT JOIN niuren_bot_accounts b ON b.user_id=u.id
      WHERE a.id=? AND u.is_active=1 AND b.id IS NULL`,[adminId]);
    return rows.length===1&&(env.COMMUNITY_ADMIN_MAIN_IDS||'').split(',').map(v=>v.trim()).includes(rows[0].main_id);
  }
  return {authorizeInTransaction:authorize,ownerInTransaction,
    saveDraftInTransaction:(db,actor,input)=>saveDraft(actor,input,null,db),startSubmitInTransaction,finishSubmitInTransaction,
    createExternalDraftInTransaction,bindExternalMediaInTransaction,createWorkflow,rotateWorkflow,revokeWorkflow,
    createAccount,updateAccount,retire,saveDraft,submit,review,resume,publish,settings,read};
}
module.exports={createBots,digest};
