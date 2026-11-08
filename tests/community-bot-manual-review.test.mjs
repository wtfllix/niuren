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

// Direct publication retains transaction, identity, revision and media integrity checks.
function setup({reason='risk_detected',enabled=true,status='awaiting_review'}={}) {
  const actor={kind:'admin',id:'9',token:'test-session'};
  const body={title:'标题',content:'正文',category_id:1,type:1,tags:[],images:[],imageDescriptions:{}};
  const row={id:'1',bot_id:'2',revision_id:'revision-1',status,reviewed_by:null};
  const current={body,content_hash:digest(body),safety_result:reason?{reason}:null};
  const bot={id:'2',user_id:'12',enabled:1,retired_at:null};
  const settings={pause_all:0,daily_publish_limit:20,max_posts_per_bot_per_day:5};
  let post=null;
  const db={beginTransaction:vi.fn(),commit:vi.fn(),rollback:vi.fn(),release:vi.fn(),execute:vi.fn(async(sql,args=[])=>{
    if(sql.includes('FROM admin_sessions'))return [[{id:'9',main_id:'owner'}]];
    if(sql.startsWith('SELECT * FROM niuren_bot_drafts'))return [[{...row}]];
    if(sql.startsWith('SELECT * FROM niuren_bot_draft_revisions'))return [[{...current}]];
    if(sql.includes('FROM niuren_bot_accounts'))return [[bot]];
    if(sql.includes('FROM niuren_bot_settings'))return [[settings]];
    if(sql.includes('niuren_bot_reviews'))throw new Error('Direct publication must not use reviews');
    if(sql.includes('SELECT post_id FROM niuren_bot_publications'))return [[post].filter(Boolean)];
    if(sql.startsWith('SELECT DATE_FORMAT'))return [[{day:'2026-11-07'}]];
    if(sql.startsWith('SELECT COUNT(*)'))return [[{total:0,per_bot:0}]];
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
  return {service,actor,row,current,bot,settings,db,publication,moderation,get post(){return post}};
}
const publish=x=>x.service.publish(x.actor,'1','revision-1');

describe('direct bot publication without review',()=>{
  it.each(['draft','awaiting_review','approved','rejected','paused','failed'])('publishes a historical %s revision without approval',async status=>{
    const x=setup({status,reason:'risk_detected',enabled:false});
    const check=vi.spyOn(x.moderation,'checkDraft');
    expect(await publish(x)).toMatchObject({status:'published',post_id:77});
    expect(check).not.toHaveBeenCalled();
    expect(x.db.execute.mock.calls.some(([sql,args])=>sql.includes('niuren_admin_audit_log')&&args[1]==='draft.publish'&&JSON.parse(args[5]).mode==='direct')).toBe(true);
  });
  it('rejects untrusted identities and stale revisions',async()=>{
    const x=setup();await expect(x.service.publish({kind:'user',id:'9'},'1','revision-1')).rejects.toMatchObject({code:403});
    await expect(x.service.publish(x.actor,'1','old-revision')).rejects.toMatchObject({code:409});
    expect(x.publication.createInTransaction).not.toHaveBeenCalled();
  });
  it('rejects a changed snapshot while allowing changes to moderation policy',async()=>{
    const x=setup();x.current.body.content='修改后的正文';
    await expect(publish(x)).rejects.toMatchObject({code:409});
    expect(x.publication.createInTransaction).not.toHaveBeenCalled();
    const y=setup();y.moderation.config.policyHash='changed';await publish(y);
  });
  it.each(['pause','disabled','quota','retired'])('retains the %s publication gate',async gate=>{
    const x=setup();if(gate==='pause')x.settings.pause_all=1;if(gate==='disabled')x.bot.enabled=0;if(gate==='quota')x.settings.daily_publish_limit=0;if(gate==='retired')x.bot.retired_at='2026-11-08';
    await expect(publish(x)).rejects.toMatchObject({code:gate==='quota'?429:423});expect(x.publication.createInTransaction).not.toHaveBeenCalled();
    expect(x.db.rollback).toHaveBeenCalledOnce();
  });
  it('returns the same post on retry without a second publication',async()=>{
    const x=setup();await publish(x);x.settings.pause_all=1;
    expect(await publish(x)).toMatchObject({post_id:77});expect(x.publication.createInTransaction).toHaveBeenCalledOnce();
  });
  it('rolls back a failed publication and revokes its capability',async()=>{
    const x=setup();let capability;x.publication.createInTransaction.mockImplementation(async(_db,actor)=>{capability=actor;throw new Error('database error')});
    await expect(publish(x)).rejects.toThrow('database error');expect(x.db.rollback).toHaveBeenCalledOnce();expect(x.db.commit).not.toHaveBeenCalled();
    expect(capability.kind).toBe('bot_service');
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
