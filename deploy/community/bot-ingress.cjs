// SPDX-License-Identifier: AGPL-3.0-or-later
// Scoped n8n ingress: create and publish atomically, without content review.
const {createHash} = require('node:crypto');
const {canonicalJSON} = require('./publication.cjs');

function fail(code,message){const error=new Error(message);error.code=code;throw error;}
function secretHash(value){return createHash('sha256').update(value).digest('hex');}
function requestHash(value){return createHash('sha256').update(canonicalJSON(value)).digest('hex');}
function text(value,field,max){
  if(typeof value!=='string'||!value.trim()||value.length>max)fail(400,field+' 无效');
  return value;
}
function externalId(value){
  if(typeof value!=='string'||!/^[A-Za-z0-9_.:@-]{1,128}$/.test(value))fail(400,'external_id 无效');
  return value;
}
function mediaIds(value){
  if(!Array.isArray(value)||value.length>20)fail(400,'media_ids 无效');
  const ids=[...new Set(value)];
  if(ids.length!==value.length||ids.some(key=>typeof key!=='string'||!/^images\/[a-zA-Z0-9][a-zA-Z0-9_.-]{0,179}$/.test(key)))fail(400,'media_ids 无效');
  return ids;
}
function sourceUrls(value){
  if(!Array.isArray(value)||value.length>20)fail(400,'source_urls 无效');
  return value.map(raw=>{
    if(typeof raw!=='string'||raw.length>1000)fail(400,'source_urls 无效');
    let url;
    try{url=new URL(raw)}catch{fail(400,'source_urls 无效')}
    if(!['http:','https:'].includes(url.protocol)||url.username||url.password||url.hash)fail(400,'source_urls 无效');
    return raw;
  });
}
function externalInput(workflow,input){
  const allowed=['bot_id','workflow_id','external_id','title','content','category_id','media_ids','source_urls'];
  if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(key=>!allowed.includes(key)))fail(400,'外部内容字段无效');
  if(String(input.bot_id)!==String(workflow.bot_id))fail(403,'Workflow 不能使用该机器人');
  if(input.workflow_id!==workflow.workflow_id)fail(403,'Workflow 与凭据不匹配');
  const content=input.content;
  if(typeof content!=='string'||Buffer.byteLength(content)>60000)fail(400,'正文无效');
  if(/<(?:img|video|audio|iframe|svg)\b|!\[[^\]]*\]\(/i.test(content))fail(400,'正文不能内嵌媒体，请使用 media_ids');
  if(!/^[1-9]\d{0,18}$/.test(String(input.category_id)))fail(400,'分类无效');
  const title=text(input.title,'标题',200);
  if(/[<>\x00-\x1f]/.test(title))fail(400,'标题包含不支持字符');
  const value={workflow_id:workflow.workflow_id,bot_id:String(workflow.bot_id),
    external_id:externalId(input.external_id),title,content,
    category_id:String(input.category_id),media_ids:mediaIds(input.media_ids ?? []),source_urls:sourceUrls(input.source_urls ?? [])};
  if(!value.title.trim()||!content.trim())fail(400,'标题和正文不能为空');
  return value;
}

function createIngress({pool,bots,env=process.env}){
  async function authenticate(secret){
    if(typeof secret!=='string'||!/^n8n_[A-Za-z0-9_-]{40,80}$/.test(secret))return null;
    const [[row]]=await pool.execute(`SELECT w.id,w.workflow_id,w.bot_id,w.label,w.secret_prefix,w.secret_hash,w.enabled,w.revoked_at,
      b.user_id,b.enabled AS bot_enabled,b.retired_at,b.created_by
      FROM niuren_bot_workflows w JOIN niuren_bot_accounts b ON b.id=w.bot_id
      WHERE w.secret_hash=?`,[secretHash(secret)]);
    return row&&row.enabled&&!row.revoked_at?row:null;
  }

  async function lockContext(db,authenticated,botIdForRequest){
    const [[settings]]=await db.execute('SELECT pause_all FROM niuren_bot_settings WHERE id=1 FOR UPDATE');
    if(!settings||Number(settings.pause_all))fail(423,'全局暂停中，不接受外部内容');
    const [[workflow]]=await db.execute(`SELECT w.*,b.user_id,b.enabled AS bot_enabled,b.retired_at,b.created_by
      FROM niuren_bot_workflows w JOIN niuren_bot_accounts b ON b.id=w.bot_id
      WHERE w.workflow_id=? FOR UPDATE`,[authenticated.workflow_id]);
    // Fence requests authenticated before a key rotation, including uploads awaiting safety checks.
    if(!workflow||!workflow.enabled||workflow.revoked_at||!authenticated.secret_hash||workflow.secret_hash!==authenticated.secret_hash)fail(401,'Workflow 凭据已失效');
    if(String(workflow.bot_id)!==String(botIdForRequest))fail(403,'Workflow 不能使用该机器人');
    if(!workflow.bot_enabled||workflow.retired_at)fail(409,'机器人未启用或已退役');
    return workflow;
  }

  async function claimNonce(db,workflow,nonce){
    await db.execute('DELETE FROM niuren_bot_request_nonces WHERE seen_at<DATE_SUB(UTC_TIMESTAMP(3),INTERVAL 15 MINUTE) LIMIT 1000');
    try{
      await db.execute('INSERT INTO niuren_bot_request_nonces (workflow_id,nonce,seen_at) VALUES (?,?,UTC_TIMESTAMP(3))',[workflow.workflow_id,nonce]);
    }catch(error){
      if(error.code==='ER_DUP_ENTRY')fail(409,'请求 nonce 已使用');
      throw error;
    }
    await db.execute('UPDATE niuren_bot_workflows SET last_used_at=UTC_TIMESTAMP(3) WHERE id=?',[workflow.id]);
  }

  async function mediaContext(workflow,botId,nonce){
    return require('./publication.cjs').transaction(pool,async db=>{
      const current=await lockContext(db,workflow,botId);
      await claimNonce(db,current,nonce);
      return current;
    });
  }

  async function bindMedia(workflow,botId,mediaKey,metadata){
    return require('./publication.cjs').transaction(pool,async db=>{
      const current=await lockContext(db,workflow,botId);
      await bots.bindExternalMediaInTransaction(db,current.bot_id,mediaKey,metadata);
      return {media_id:mediaKey};
    });
  }

  async function createDraft(workflow,inputValue,{nonce,sourceIp,userAgent}={}){
    const input=externalInput(workflow,inputValue);
    return require('./publication.cjs').transaction(pool,async db=>{
      const current=await lockContext(db,workflow,input.bot_id);
      await claimNonce(db,current,nonce);
      for(const key of input.media_ids){
        const [[media]]=await db.execute(`SELECT m.content_type,m.retired_at,bm.media_key FROM niuren_media m
          LEFT JOIN niuren_bot_media bm ON bm.media_key=m.media_key AND bm.bot_id=?
          WHERE m.media_key=? FOR SHARE`,[current.bot_id,key]);
        if(!media||media.retired_at||!media.content_type.startsWith('image/')||!media.media_key)fail(400,'媒体未登记、未授权给该机器人或不可用');
      }
      const hash=requestHash(input);
      await db.execute(`INSERT IGNORE INTO niuren_bot_external_requests
        (workflow_id,external_id,request_hash,source_urls,source_ip,user_agent,last_requested_at)
        VALUES (?,?,?,?,?,?,UTC_TIMESTAMP(3))`,
        [current.workflow_id,input.external_id,hash,JSON.stringify(input.source_urls),sourceIp||null,String(userAgent||'').slice(0,255)]);
      const [[request]]=await db.execute(`SELECT request_hash,draft_id,request_count FROM niuren_bot_external_requests
        WHERE workflow_id=? AND external_id=? FOR UPDATE`,[current.workflow_id,input.external_id]);
      if(request.request_hash!==hash)fail(409,'相同幂等键已用于不同内容');
      if(request.draft_id){
        await db.execute(`UPDATE niuren_bot_external_requests SET request_count=request_count+1,source_ip=?,user_agent=?,
          last_requested_at=UTC_TIMESTAMP(3) WHERE workflow_id=? AND external_id=?`,
          [sourceIp||null,String(userAgent||'').slice(0,255),current.workflow_id,input.external_id]);
        const [[published]]=await db.execute('SELECT post_id FROM niuren_bot_publications WHERE draft_id=?',[request.draft_id]);
        // Historical unposted requests are returned without publishing an old backlog.
        return {draft_id:String(request.draft_id),post_id:published?.post_id||null,status:'duplicate',publication_status:published?'published':'draft',workflow_id:current.workflow_id,external_id:input.external_id};
      }
      const mediaUrls=input.media_ids.map(key=>new URL('/api/files/'+key,env.COMMUNITY_URL).href);
      const metadata={workflow_id:current.workflow_id,external_id:input.external_id,source_ip:sourceIp||null,source_urls:input.source_urls};
      const draft=await bots.createExternalDraftInTransaction(db,current.bot_id,{
        title:input.title,content:input.content,category_id:input.category_id,images:mediaUrls,
        imageDescriptions:{},tags:[],type:1
      },metadata);
      await db.execute(`UPDATE niuren_bot_external_requests SET draft_id=?,request_hash=?,source_urls=?,last_requested_at=UTC_TIMESTAMP(3)
        WHERE workflow_id=? AND external_id=?`,[draft.id,hash,JSON.stringify(input.source_urls),current.workflow_id,input.external_id]);
      return {draft_id:String(draft.id),revision_id:draft.revision_id,post_id:draft.post_id,publication_status:'published',status:'created',workflow_id:current.workflow_id,external_id:input.external_id};
    });
  }

  return {authenticate,mediaContext,bindMedia,createDraft};
}

module.exports={createIngress,secretHash,requestHash,externalInput};
