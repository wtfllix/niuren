// Isolated n8n API, replay, media, idempotency and publication checks.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {createRequire} from 'node:module';
const execFileAsync=promisify(execFile);

export async function runIngressChecks({pool,request,ok,source,socket,setTextRisk}){
  const require=createRequire(path.join(source,'package.json'));
  const {secretHash}=require('./niuren-bot-ingress.cjs');
  const ingress=require('./niuren-bot-ingress-runtime.cjs').service;
  const {migrate}=require('./niuren-migrate.cjs');
  const checks=[];
  const png=await require('sharp')({create:{width:64,height:48,channels:3,background:'#65785a'}}).png().toBuffer();
  async function externalRequest(url,key,body,{nonce=randomUUID(),form,method='POST'}={}){
    return request(url,{method,actor:null,body,form,headers:{Authorization:`Bearer ${key}`,'X-Niuren-Timestamp':String(Math.floor(Date.now()/1000)),'X-Niuren-Nonce':nonce}});
  }
  async function createBot(name){
    const created=await ok('/api/admin/bots',{method:'POST',body:{nickname:name,bio:'n8n 隔离测试',default_category_id:1}});
    await ok(`/api/admin/bots/${created.id}`,{method:'PUT',body:{enabled:true}});
    return created;
  }
  async function workflow(bot,id){
    return ok(`/api/admin/bots/${bot.id}/workflows`,{method:'POST',body:{workflow_id:id,label:id}});
  }
  async function settings(values={}){
    const current=await ok('/api/admin/bot-settings');
    return ok('/api/admin/bot-settings',{method:'PUT',body:{...current,pause_all:false,pause_auto_publish:false,default_review_required:false,daily_publish_limit:100,max_posts_per_bot_per_day:100,...values}});
  }

  await settings();
  const bot=await createBot('n8n 主机器人'),other=await createBot('n8n 其他机器人');
  const main=await workflow(bot,'daily-esports'),revoked=await workflow(bot,'revoked-workflow'),otherWorkflow=await workflow(other,'other-events');
  const [[stored]]=await pool.execute('SELECT secret_hash,secret_prefix FROM niuren_bot_workflows WHERE workflow_id=?',[main.workflow_id]);
  assert.equal(stored.secret_hash,secretHash(main.api_key));assert.notEqual(stored.secret_hash,main.api_key);assert(!main.api_key.endsWith(stored.secret_prefix));
  checks.push('admin issues a dedicated Workflow key stored only as a SHA-256 hash');

  const invalid=await externalRequest('/api/internal/bot-content','n8n_invalid_invalid_invalid_invalid_invalid_invalid',{});
  assert.equal(invalid.http,401);
  const timestamp=await request('/api/internal/bot-content',{method:'POST',actor:null,body:{},headers:{Authorization:`Bearer ${main.api_key}`,'X-Niuren-Timestamp':'1','X-Niuren-Nonce':randomUUID()}});
  assert.equal(timestamp.http,401);
  checks.push('invalid credentials and stale timestamps are rejected');

  const form=new FormData();form.append('bot_id',String(bot.id));form.append('file',new Blob([png],{type:'image/png'}),'daily.png');
  const media=await externalRequest('/api/internal/bot-media',main.api_key,null,{form});assert.equal(media.code,201,JSON.stringify(media));
  const [[bound]]=await pool.execute('SELECT COUNT(*) AS total FROM niuren_bot_media WHERE bot_id=? AND media_key=?',[bot.id,media.data.media_id]);assert.equal(bound.total,1);
  setTextRisk('medium');
  const riskyForm=new FormData();riskyForm.append('bot_id',String(bot.id));riskyForm.append('file',new Blob([png],{type:'image/png'}),'risky.png');
  assert.equal((await externalRequest('/api/internal/bot-media',main.api_key,null,{form:riskyForm})).http,201);
  setTextRisk('none');
  checks.push('external image upload validates real bytes, reuses media storage and authorizes it for the mapped bot');

  const body={bot_id:bot.id,workflow_id:main.workflow_id,external_id:'daily-2026-10-29',title:'今日赛事日报',content:'n8n 生成的外部内容',category_id:1,media_ids:[media.data.media_id],source_urls:['https://example.test/source']};
  const first=await externalRequest('/api/internal/bot-content',main.api_key,body);assert.equal(first.http,201,JSON.stringify(first));assert.equal(first.data.status,'created');
  const draft=await ok(`/api/admin/bot-drafts/${first.data.draft_id}`);assert.equal(draft.status,'published');assert.equal(first.data.publication_status,'published');assert(first.data.post_id);assert.equal(draft.body.images.length,1);
  const [[directPosts]]=await pool.execute('SELECT COUNT(*) AS total FROM posts WHERE user_id=?',[bot.user_id]);assert.equal(directPosts.total,1);
  const [[externalRow]]=await pool.execute('SELECT draft_id,request_count,source_urls FROM niuren_bot_external_requests WHERE workflow_id=? AND external_id=?',[main.workflow_id,body.external_id]);
  assert.equal(String(externalRow.draft_id),first.data.draft_id);assert.equal(externalRow.request_count,1);assert(externalRow.source_urls);
  checks.push('valid n8n content publishes immediately with linked history, post ID and authorized media');

  const duplicate=await externalRequest('/api/internal/bot-content',main.api_key,body);assert.equal(duplicate.http,200);assert.equal(duplicate.data.status,'duplicate');assert.equal(duplicate.data.draft_id,first.data.draft_id);assert.equal(duplicate.data.post_id,first.data.post_id);assert.equal(duplicate.data.publication_status,'published');
  const conflict=await externalRequest('/api/internal/bot-content',main.api_key,{...body,title:'不同标题'});assert.equal(conflict.http,409);
  const replayNonce='replay-nonce-1234567890';
  const replayBody={...body,external_id:'replay-external'};
  assert.equal((await externalRequest('/api/internal/bot-content',main.api_key,replayBody,{nonce:replayNonce})).http,201);
  assert.equal((await externalRequest('/api/internal/bot-content',main.api_key,replayBody,{nonce:replayNonce})).http,409);
  checks.push('same external key returns the draft, changed content conflicts, and exact nonce replay is rejected');

  const concurrentBody={...body,external_id:'concurrent-external'};
  const concurrent=await Promise.all(Array.from({length:8},()=>externalRequest('/api/internal/bot-content',main.api_key,concurrentBody)));
  assert(concurrent.every(result=>[200,201].includes(result.http)),JSON.stringify(concurrent));
  assert.equal(new Set(concurrent.map(result=>result.data?.draft_id)).size,1);assert.equal(new Set(concurrent.map(result=>result.data?.post_id)).size,1);assert(concurrent.every(r=>r.data.post_id));
  const [[concurrentCount]]=await pool.execute('SELECT COUNT(*) AS total FROM niuren_bot_drafts d JOIN niuren_bot_external_requests er ON er.draft_id=d.id WHERE er.workflow_id=? AND er.external_id=?',[main.workflow_id,concurrentBody.external_id]);
  assert.equal(concurrentCount.total,1);
  checks.push('eight concurrent identical external requests create exactly one post');

  assert.equal((await externalRequest('/api/internal/bot-content',main.api_key,{...body,bot_id:other.id,external_id:'wrong-bot'})).http,403);
  assert.equal((await externalRequest('/api/internal/bot-content',otherWorkflow.api_key,{...body,bot_id:other.id,workflow_id:otherWorkflow.workflow_id,external_id:'other-content',media_ids:[]})).http,201);
  assert.equal((await externalRequest('/api/internal/bot-content',main.api_key,{...body,external_id:'bad-category',category_id:999999})).http,400);
  assert.equal((await externalRequest('/api/internal/bot-content',main.api_key,{...body,external_id:'bad-media',media_ids:['images/missing.png']})).http,400);
  const badForm=new FormData();badForm.append('bot_id',String(bot.id));badForm.append('file',new Blob([Buffer.from('not an image')],{type:'image/png'}),'bad.png');
  assert.equal((await externalRequest('/api/internal/bot-media',main.api_key,null,{form:badForm})).http,400);
  checks.push('workflow bot scope, category, media authorization and real image bytes are enforced');

  await settings({pause_all:true});assert.equal((await externalRequest('/api/internal/bot-content',main.api_key,{...body,external_id:'paused'})).http,423);await settings();
  await ok(`/api/admin/bots/${bot.id}`,{method:'PUT',body:{enabled:false}});assert.equal((await externalRequest('/api/internal/bot-content',main.api_key,{...body,external_id:'disabled'})).http,409);
  await ok(`/api/admin/bots/${bot.id}`,{method:'PUT',body:{enabled:true}});
  checks.push('global pause and disabled bots reject new external drafts');

  assert.equal((await request(`/api/internal/bot-drafts/${first.data.draft_id}/approve`,{method:'POST',actor:null,body:{},headers:{Authorization:`Bearer ${main.api_key}`,'X-Niuren-Timestamp':String(Math.floor(Date.now()/1000)),'X-Niuren-Nonce':randomUUID()}})).http,404);
  checks.push('the internal API exposes no approval or publication route');

  assert.equal((await ok('/api/posts/'+first.data.post_id,{actor:null})).status,0);
  const [[reviewCount]]=await pool.execute('SELECT COUNT(*) AS total FROM niuren_bot_reviews WHERE draft_id=?',[first.data.draft_id]);assert.equal(reviewCount.total,0);
  // Quota failures roll back ingress idempotency, allowing the same payload to retry later.
  await settings({daily_publish_limit:0});
  const blockedBody={...body,external_id:'quota-retry'};assert.equal((await externalRequest('/api/internal/bot-content',main.api_key,blockedBody)).http,429);
  const [[blocked]]=await pool.execute('SELECT COUNT(*) AS total FROM niuren_bot_external_requests WHERE workflow_id=? AND external_id=?',[main.workflow_id,blockedBody.external_id]);assert.equal(blocked.total,0);
  await settings();assert.equal((await externalRequest('/api/internal/bot-content',main.api_key,blockedBody)).http,201);
  checks.push('external publishing has no review record; quota failures roll back and the same payload can retry');

  const inFlight=await ingress.authenticate(main.api_key);
  const rotated=await ok(`/api/admin/bot-workflows/${main.id}/rotate`,{method:'POST',body:{}});assert(rotated.api_key);
  await assert.rejects(ingress.createDraft(inFlight,{...body,external_id:'in-flight-old-key'},{nonce:randomUUID()}),error=>error.code===401);
  await assert.rejects(ingress.mediaContext(inFlight,bot.id,randomUUID()),error=>error.code===401);
  await assert.rejects(ingress.bindMedia(inFlight,bot.id,media.data.media_id,{}),error=>error.code===401);
  const [[staleWrites]]=await pool.execute('SELECT COUNT(*) AS total FROM niuren_bot_external_requests WHERE workflow_id=? AND external_id=?',[main.workflow_id,'in-flight-old-key']);assert.equal(staleWrites.total,0);
  checks.push('rotation fences already authenticated requests before draft creation or media authorization');
  assert.equal((await externalRequest('/api/internal/bot-content',main.api_key,{...body,external_id:'old-key'})).http,401);
  assert.equal((await externalRequest('/api/internal/bot-content',rotated.api_key,{...body,external_id:'new-key'})).http,201);
  await ok(`/api/admin/bot-workflows/${revoked.id}/revoke`,{method:'POST',body:{}});
  assert.equal((await externalRequest('/api/internal/bot-content',revoked.api_key,{...body,external_id:'revoked'})).http,401);
  checks.push('key rotation and revocation take effect immediately');

  const oversized='x'.repeat(140000);assert.equal((await externalRequest('/api/internal/bot-content',rotated.api_key,{...body,external_id:'oversized',content:oversized})).http,413);
  checks.push('external content is constrained by a 128KB request limit');
  let limited=false;
  for(let index=0;index<80&&!limited;index++){
    const response=await externalRequest('/api/internal/bot-content',rotated.api_key,{bot_id:bot.id,workflow_id:main.workflow_id});
    if(response.http===429)limited=true;
    else assert.equal(response.http,400);
  }
  assert(limited);
  checks.push('per-Workflow HTTP rate limiting returns 429');
  checks.push(...await verifyMigrations({require,socket,source,migrate}));
  return checks;
}

async function verifyMigrations({require,socket,source,migrate}){
  const mysql=require('mysql2/promise');
  const full=path.join(source,'niuren-migrations');
  const scratch=await fs.mkdtemp(path.join(os.tmpdir(),'niuren-community-ingress-migrations-'));
  const stages={};const migrationCount=(await fs.readdir(full)).filter(n=>n.endsWith('.sql')).length;
  for(const count of [3,4]){
    const directory=path.join(scratch,'001-00'+count);
    await fs.mkdir(directory);
    for(const filename of (await fs.readdir(full)).filter(name=>Number(name.slice(0,3))<=count))await fs.copyFile(path.join(full,filename),path.join(directory,filename));
    stages[count]=directory;
  }
  const initSQL=await fs.readFile(path.join(source,'scripts/init-database.sql'),'utf8');
  const adapterSQL=await Promise.all(['bridge.sql','media.sql','moderation.sql'].map(name=>fs.readFile(path.resolve(source,'..',name),'utf8')));
  async function database(label,callback){
    const name='niuren_'+label+'_'+randomUUID().replaceAll('-','').slice(0,12);
    const admin=await mysql.createConnection({socketPath:socket,user:'root',multipleStatements:true});
    try{
      await admin.query('CREATE DATABASE `'+name+'` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
      await admin.query('USE `'+name+'`');
      await admin.query(initSQL.replaceAll('xiaoshiliu',name));
      for(const sql of adapterSQL)await admin.query(sql.replaceAll('xiaoshiliu',name));
      const target=mysql.createPool({socketPath:socket,user:'root',database:name,connectionLimit:2,charset:'utf8mb4'});
      try{await callback(target)}finally{await target.end()}
    }finally{await admin.query('DROP DATABASE IF EXISTS `'+name+'`');await admin.end()}
  }
  const ledger=async target=>{
    const [[row]]=await target.execute('SELECT COUNT(*) AS total FROM niuren_schema_migrations');
    const [[table]]=await target.execute("SELECT COUNT(*) AS total FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name='niuren_bot_workflows'");
    return {ledger:row.total,workflows:table.total};
  };
  try{
    await database('ingress_clean',async target=>{await migrate(target,full);assert.deepEqual(await ledger(target),{ledger:migrationCount,workflows:1})});
    await database('ingress_003',async target=>{await migrate(target,stages[3]);assert.deepEqual(await ledger(target),{ledger:3,workflows:0});await migrate(target,full);assert.deepEqual(await ledger(target),{ledger:migrationCount,workflows:1})});
    await database('ingress_004',async target=>{await migrate(target,stages[4]);assert.deepEqual(await ledger(target),{ledger:4,workflows:0});await migrate(target,full);assert.deepEqual(await ledger(target),{ledger:migrationCount,workflows:1})});
    await database('ingress_legacy',async target=>{
      await migrate(target,stages[3]);
      await target.execute("INSERT INTO niuren_schema_migrations (version,filename,checksum,state,applied_at) VALUES ('004','004-bot-jobs.sql',REPEAT('a',64),'applied',NOW())");
      await assert.rejects(migrate(target,full),/mismatch|dirty/i);assert.deepEqual(await ledger(target),{ledger:4,workflows:0});
    });
    await rollbackDrill({mysql,socket,initSQL,adapterSQL,stages,migrate,full,scratch});
    return [
      '005 applies to a clean database, after 001-003, and after 001-004',
      'a legacy 004-bot-jobs ledger blocks before 005 DDL',
      'a pre-005 database dump restores cleanly without gaining ingress tables'
    ];
  }finally{await fs.rm(scratch,{recursive:true,force:true})}
}

async function rollbackDrill({mysql,socket,initSQL,adapterSQL,stages,migrate,full,scratch}){
  const dump=process.env.COMMUNITY_MYSQL_DUMP||'/tmp/niuren-mysql-8.0.46/bin/mysqldump';
  await fs.access(dump);
  const name='niuren_ingress_rollback_'+randomUUID().replaceAll('-','').slice(0,12),backup=path.join(scratch,'pre-005.sql');
  const admin=await mysql.createConnection({socketPath:socket,user:'root',multipleStatements:true});
  try{
    await admin.query('CREATE DATABASE `'+name+'` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
    await admin.query('USE `'+name+'`');
    await admin.query(initSQL.replaceAll('xiaoshiliu',name));
    for(const sql of adapterSQL)await admin.query(sql.replaceAll('xiaoshiliu',name));
    const target=mysql.createPool({socketPath:socket,user:'root',database:name,connectionLimit:2,charset:'utf8mb4'});
    try{
      await migrate(target,stages[4]);
      const {stdout}=await execFileAsync(dump,['--no-defaults','--protocol=socket','--socket='+socket,'--user=root','--skip-comments','--single-transaction',name],{maxBuffer:20*1024*1024});
      await fs.writeFile(backup,stdout);
      await migrate(target,full);
      const [[applied]]=await target.execute("SELECT COUNT(*) AS total FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name='niuren_bot_workflows'");assert.equal(applied.total,1);
    }finally{await target.end()}
    await admin.query('DROP DATABASE `'+name+'`');
    await admin.query('CREATE DATABASE `'+name+'` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
    await admin.query('USE `'+name+'`');
    await admin.query(await fs.readFile(backup,'utf8'));
    const [[ledgerRow]]=await admin.query('SELECT COUNT(*) AS total FROM niuren_schema_migrations');assert.equal(ledgerRow.total,4);
    const [[workflowTable]]=await admin.query("SELECT COUNT(*) AS total FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name='niuren_bot_workflows'");assert.equal(workflowTable.total,0);
  }finally{await admin.query('DROP DATABASE IF EXISTS `'+name+'`');await admin.end()}
}
