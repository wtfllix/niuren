import {describe,it,expect,vi} from 'vitest';
import {createRequire} from 'node:module';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
const require=createRequire(import.meta.url);
const {createBots,digest}=require('../deploy/community/bots.cjs');
const {createModeration}=require('../deploy/community/moderation.cjs');
const {createBotAuthority}=require('../deploy/community/bot-authority.cjs');

// Exercise the service transaction and real evidence checks without a production database.
function setup({reason='risk_detected',enabled=true,status='awaiting_review'}={}) {
  const actor={kind:'admin',id:'9',token:'test-session'};
  const body={title:'标题',content:'正文',category_id:1,type:1,tags:[],images:[],imageDescriptions:{}};
  const row={id:'1',bot_id:'2',revision_id:'revision-1',status,reviewed_by:null};
  const current={body,content_hash:digest(body),safety_result:reason?{reason}:null};
  const bot={id:'2',user_id:'12',enabled:1,retired_at:null};
  const settings={pause_all:0,daily_publish_limit:20,max_posts_per_bot_per_day:5};
  let review=null,post=null;
  const db={beginTransaction:vi.fn(),commit:vi.fn(),rollback:vi.fn(),release:vi.fn(),execute:vi.fn(async(sql,args=[])=>{
    if(sql.includes('FROM admin_sessions'))return [[{id:'9',main_id:'owner'}]];
    if(sql.startsWith('SELECT * FROM niuren_bot_drafts'))return [[{...row}]];
    if(sql.startsWith('SELECT * FROM niuren_bot_draft_revisions'))return [[{...current}]];
    if(sql.includes('FROM niuren_bot_accounts'))return [[bot]];
    if(sql.includes('FROM niuren_bot_settings'))return [[settings]];
    if(sql.includes('FROM niuren_bot_reviews'))return [[review].filter(Boolean)];
    if(sql.includes('SELECT post_id FROM niuren_bot_publications'))return [[post].filter(Boolean)];
    if(sql.startsWith('SELECT DATE_FORMAT'))return [[{day:'2026-11-07'}]];
    if(sql.startsWith('SELECT COUNT(*)'))return [[{total:0,per_bot:0}]];
    if(sql.startsWith('INSERT INTO niuren_bot_reviews')) {
      review={reviewed_by:args[3],remark:args[4],manual_override:args[5],evidence_hash:args[6],policy_hash:args[7]};return [{}];
    }
    if(sql.startsWith('INSERT INTO niuren_bot_publications')){post={post_id:args[3]};return [{}]}
    if(sql.startsWith('UPDATE niuren_bot_drafts SET status=?')) {row.status=args[0];if(args.length===3)row.reviewed_by=args[1];return [{}]}
    if(sql.startsWith('UPDATE niuren_bot_drafts SET status=')) {row.status=sql.match(/status='(\w+)'/)[1];return [{}]}
    if(sql.startsWith('UPDATE niuren_bot_draft_revisions')||sql.startsWith('INSERT INTO niuren_admin_audit_log'))return [{}];
    throw new Error('Unexpected SQL: '+sql);
  })};
  const pool={getConnection:async()=>db,execute:db.execute};
  const moderation=createModeration({pool,client:{text:vi.fn(),image:vi.fn()},env:{COMMUNITY_MODERATION_ENABLED:String(enabled),COMMUNITY_MODERATION_ACCESS_KEY_ID:'test-only',COMMUNITY_MODERATION_ACCESS_KEY_SECRET:'test-only'}});
  const publication={prepareInTransaction:vi.fn(async()=>({...body,category:body.category_id,imageRows:[]})),createInTransaction:vi.fn(async()=>({data:{id:77}}))};
  const service=createBots({pool,moderation,publication,authority:createBotAuthority(),env:{COMMUNITY_ADMIN_MAIN_IDS:'owner'}});
  return {service,actor,row,current,bot,settings,db,publication,moderation,get review(){return review}};
}
const approve=x=>x.service.review(x.actor,'1','revision-1','approved','已人工检查全部图文',true);
const publish=x=>x.service.publish(x.actor,'1','revision-1');

describe('explicit administrator manual bot approval',()=>{
  it.each([{reason:'risk_detected'},{reason:'provider_unavailable'},{reason:'moderation_disabled',enabled:false},{reason:null,status:'draft',enabled:false}])('publishes an explicitly reviewed revision: %j',async options=>{
    const x=setup(options);await approve(x);
    expect(x.review.manual_override).toBe(1);expect(x.current.safety_result?.reason??null).toBe(options.reason);
    expect(await publish(x)).toMatchObject({status:'published',post_id:77});
    expect(x.db.execute.mock.calls.some(([sql,args])=>sql.includes('niuren_admin_audit_log')&&args[1]==='draft.manual_approved')).toBe(true);
  });
  it('keeps ordinary approval blocked by a failed machine result',async()=>{
    const x=setup();await expect(x.service.review(x.actor,'1','revision-1','approved')).rejects.toMatchObject({code:409});expect(x.review).toBeNull();
  });
  it.each(['','   '])('requires a nonempty manual approval reason: %j',async remark=>{
    const x=setup();await expect(x.service.review(x.actor,'1','revision-1','approved',remark,true)).rejects.toMatchObject({code:400});expect(x.review).toBeNull();
  });
  it('rejects untrusted identities and stale revisions',async()=>{
    const x=setup();await expect(x.service.review({kind:'user',id:'9'},'1','revision-1','approved','原因',true)).rejects.toMatchObject({code:403});
    await expect(x.service.review(x.actor,'1','old-revision','approved','原因',true)).rejects.toMatchObject({code:409});expect(x.review).toBeNull();
  });
  it('does not reuse manual approval for an edited version',async()=>{
    const x=setup();await approve(x);x.row.revision_id='revision-2';x.row.status='draft';x.row.reviewed_by=null;
    await expect(x.service.publish(x.actor,'1','revision-2')).rejects.toMatchObject({code:409});expect(x.publication.createInTransaction).not.toHaveBeenCalled();
  });
  it('invalidates manual evidence after content or policy changes',async()=>{
    for(const change of [x=>{x.current.body.content='修改后的正文'},x=>{x.moderation.config.policyHash='changed'}]) {
      const x=setup();await approve(x);change(x);await expect(publish(x)).rejects.toMatchObject({code:409});expect(x.publication.createInTransaction).not.toHaveBeenCalled();
    }
  });
  it.each(['pause','disabled','quota'])('retains the %s publication gate',async gate=>{
    const x=setup();await approve(x);if(gate==='pause')x.settings.pause_all=1;if(gate==='disabled')x.bot.enabled=0;if(gate==='quota')x.settings.daily_publish_limit=0;
    await expect(publish(x)).rejects.toMatchObject({code:gate==='quota'?429:423});expect(x.publication.createInTransaction).not.toHaveBeenCalled();
  });
  it('can resume manual approval after a publication pause',async()=>{
    const x=setup({enabled:false});await approve(x);x.row.status='paused';await x.service.resume(x.actor,'1','revision-1');expect(x.row.status).toBe('approved');await publish(x);
  });
});


describe('manual image evidence',()=>{
  it('permits a manually reviewed GIF while rejecting replaced bytes and retired media',async()=>{
    const directory=await fs.mkdtemp(path.join(os.tmpdir(),'niuren-bot-review-'));
    try {
      await fs.mkdir(path.join(directory,'images'));
      const bytes=Buffer.from('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==','base64');
      const filename=path.join(directory,'images/test.gif');await fs.writeFile(filename,bytes);
      const media={media_key:'images/test.gif',sha256:createHash('sha256').update(bytes).digest('hex'),byte_size:bytes.length,content_type:'image/gif',retired_at:null};
      const db={execute:async()=>[[media]]};
      const mod=createModeration({pool:db,env:{COMMUNITY_MODERATION_ENABLED:'false',COMMUNITY_URL:'https://community.example.test',COMMUNITY_MEDIA_DIR:directory}});
      const body={title:'动图',content:'人工检查 <img src="/api/files/images/test.gif">',images:[]};
      const evidence=await mod.draftEvidence(db,body,'12');
      const verify=()=>mod.verifyDraft(db,body,'12',evidence.hash,mod.config.policyHash,{manual:true});
      expect(await verify()).toBe(true);
      expect(await mod.verifyDraft(db,body,'12',evidence.hash,mod.config.policyHash)).toBe(false);
      await fs.writeFile(filename,Buffer.from('changed'));expect(await verify()).toBe(false);
      await fs.writeFile(filename,bytes);media.retired_at='2026-11-07';expect(await verify()).toBe(false);
    } finally {await fs.rm(directory,{recursive:true,force:true})}
  });
});
