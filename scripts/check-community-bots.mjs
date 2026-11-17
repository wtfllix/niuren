// Real MySQL, SSO-bound HTTP and browser tests. Only a dedicated /tmp socket is accepted.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import {randomBytes,randomUUID,createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
const root=path.resolve(import.meta.dirname,'..'),source=path.join(root,'.local/community/source/express-project'),front=path.join(root,'.local/community/source/vue3-project');
const require=createRequire(path.join(source,'package.json'));
const socket=process.argv[2],ui=process.argv.includes('--ui');
if(!socket||!/^\/tmp\/niuren-community-v1[ab]-[a-zA-Z0-9_/-]+\.sock$/.test(socket))throw new Error('Only dedicated /tmp/niuren-community-v1a-*/mysql.sock test sockets are allowed');
const mysql=require('mysql2/promise'),express=require('express'),jwt=require('jsonwebtoken');
const database='niuren_v1b_test_'+randomBytes(6).toString('hex'),directory=await fs.mkdtemp(path.join(os.tmpdir(),'niuren-community-v1b-media-'));
const connection=await mysql.createConnection({socketPath:socket,user:'root',multipleStatements:true});
let pool,server,mainServer,vite,browser;
let textRisk='none',mainActive=true,imageCalls=0;
const checks=[];
const artifacts=path.join(root,'.local/community/v1b-checks');
await fs.mkdir(artifacts,{recursive:true});
try{
  const [[mysqlVersion]]=await connection.query('SELECT VERSION() AS version');assert.match(mysqlVersion.version,/^8\./);
  await connection.query('CREATE DATABASE `'+database+'` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');await connection.query('USE `'+database+'`');
  for(const file of [path.join(source,'scripts/init-database.sql'),...['bridge','media','moderation'].map(n=>path.join(root,'deploy/community',n+'.sql'))])await connection.query((await fs.readFile(file,'utf8')).replaceAll('xiaoshiliu',database));
  pool=mysql.createPool({socketPath:socket,user:'root',database,connectionLimit:24,charset:'utf8mb4'});
  mainServer=http.createServer(async(req,res)=>{for await(const chunk of req){void chunk}res.setHeader('Content-Type','application/json');res.end(JSON.stringify({active:mainActive,expiresAt:new Date(Date.now()+3600000).toISOString()}))});
  await new Promise(resolve=>mainServer.listen(0,'127.0.0.1',resolve));
  const secret=randomBytes(32).toString('hex'),ssoSecret=randomBytes(32).toString('hex'),mainOrigin='http://127.0.0.1:'+mainServer.address().port;
  Object.assign(process.env,{NODE_ENV:'test',NIUREN_SITE_URL:mainOrigin,COMMUNITY_URL:'https://community.example.test',COMMUNITY_SSO_SECRET:ssoSecret,JWT_SECRET:secret,COMMUNITY_ADMIN_MAIN_IDS:'main-owner',COMMUNITY_MEDIA_DIR:directory,COMMUNITY_MEDIA_RESERVE_BYTES:'0',COMMUNITY_MODERATION_ENABLED:'true',COMMUNITY_MODERATION_ACCESS_KEY_ID:'test-only',COMMUNITY_MODERATION_ACCESS_KEY_SECRET:'test-only',COMMUNITY_MEDIA_WRITE_STORAGE:'local',IP_LOCATION_ENABLED:'false'});
  delete process.env.COMMUNITY_MEDIA_PUBLIC_ORIGIN;
  const config=require.resolve('./config/config');require.cache[config]={id:config,filename:config,loaded:true,exports:{pool,jwt:{secret,expiresIn:'1h',refreshExpiresIn:'1h'},database:{host:'DO_NOT_CONNECT',database},upload:{image:{maxSize:'10mb'},video:{maxSize:'30mb'}},sensitiveWordCheck:{enabled:false,userWhitelist:[]},ipLocation:{enabled:false},email:{enabled:false,smtp:{host:'127.0.0.1',auth:{}},from:{}},rateLimit:{loginLock:{enabled:false}}}};
  const {migrate}=require('./niuren-migrate.cjs');await migrate(pool);await migrate(pool);
  const [[initial]]=await pool.execute('SELECT * FROM niuren_bot_settings WHERE id=1');assert.equal(initial.pause_all,1);assert.equal(initial.pause_auto_publish,0);assert.equal(initial.default_review_required,0);
  const [[empty]]=await pool.execute('SELECT COUNT(*) AS total FROM niuren_bot_accounts');assert.equal(empty.total,0);checks.push('migration defaults are paused; no operational bots seeded');
  await pool.execute("INSERT INTO users (id,user_id,nickname,password,email) VALUES (3,'member3','管理员的普通身份',NULL,NULL),(4,'member4','普通用户',NULL,NULL)");
  await pool.execute("INSERT INTO admin (id,username,password) VALUES (9,'local-admin','unused')");
  await pool.execute("INSERT INTO niuren_accounts (main_id,user_id) VALUES ('main-owner',3),('ordinary-main',4)");
  await pool.execute('INSERT INTO niuren_profile_setup (user_id) VALUES (3),(4)');await pool.execute('INSERT INTO niuren_civility_ack (user_id,version) VALUES (3,1),(4,1)');
  const tokens={};
  for(const id of [3,4]){tokens[id]=jwt.sign({userId:id},secret,{expiresIn:'1h'});await pool.execute('INSERT INTO user_sessions (user_id,token,expires_at) VALUES (?,?,DATE_ADD(NOW(),INTERVAL 1 HOUR))',[id,tokens[id]]);await pool.execute('INSERT INTO niuren_sessions (token_hash,main_id,session_id) VALUES (?,?,?)',[createHash('sha256').update(tokens[id]).digest('hex'),id===3?'main-owner':'ordinary-main','session-'+id]);}
  tokens.local=jwt.sign({type:'admin',adminId:9,username:'local-admin'},secret,{expiresIn:'1h'});await pool.execute('INSERT INTO admin_sessions (admin_id,token,expires_at) VALUES (9,?,DATE_ADD(NOW(),INTERVAL 1 HOUR))',[tokens.local]);
  const {botAuthority}=require('./niuren-bot-authority.cjs'),{event}=require('./publication.cjs');
  const moderation=require('./niuren-moderation.cjs').createModeration({pool,beforePublish:botAuthority.beforePublish,recordEvent:event,client:{text:async()=>({riskLevel:textRisk}),image:async()=>{imageCalls++;return {riskLevel:textRisk}}}});
  const modFile=require.resolve('./niuren-moderation-runtime.cjs');require.cache[modFile]={id:modFile,filename:modFile,loaded:true,exports:moderation};
  const bridge=require('./niuren-bridge.cjs');bridge.installAuth();
  const media=require('./niuren-media.cjs');media.installUploads();
  const app=express();app.use('/api/internal',require('./niuren-bot-ingress-runtime.cjs').router);app.use(express.json());bridge.mount(app);media.mount(app);
  for(const name of ['auth','posts','users','upload','categories','comments','likes','search','notifications'])app.use('/api/'+name,require('./routes/'+name));
  app.use('/api/admin',require('./niuren-bots-runtime.cjs').router);app.use('/api/admin',require('./routes/admin'));
  server=await new Promise(resolve=>{const value=app.listen(0,'127.0.0.1',()=>resolve(value))});const origin='http://127.0.0.1:'+server.address().port;
  async function request(url,{method='GET',actor='main',body,form,headers={}}={}){
    if(actor&&tokens[actor])headers.Authorization='Bearer '+tokens[actor];if(body)headers['Content-Type']='application/json';
    const response=await fetch(origin+url,{method,headers,body:form||(body?JSON.stringify(body):undefined),redirect:'manual'});
    let value;try{value=await response.json()}catch{value={}}
    return {http:response.status,...value};
  }
  const session=await request('/api/niuren/admin-session',{method:'POST',actor:3,body:{},headers:{Origin:process.env.COMMUNITY_URL}});assert.equal(session.code,200,JSON.stringify(session));tokens.main=session.data.tokens.access_token;const admin=session.data.admin;
  const ok=async(url,options)=>{const r=await request(url,options);assert.equal(r.code,200,JSON.stringify(r));return r.data};
  // The read boundary must return booleans, and a raw read must be saveable without overriding
  // the two V1-B fields the form never edits (TINYINT 1 leaking through used to fail both).
  const raw=await ok('/api/admin/bot-settings');assert.equal(typeof raw.pause_auto_publish,'boolean');assert.equal(typeof raw.default_review_required,'boolean');
  const rawSaved=await ok('/api/admin/bot-settings',{method:'PUT',body:{...raw,pause_all:false}});assert.equal(rawSaved.pause_auto_publish,false);assert.equal(rawSaved.default_review_required,false);
  checks.push('bot settings GET returns booleans and its raw payload can be saved without field overrides');
  for(const actor of [null,4,'local']){const r=await request('/api/admin/bots',{actor});assert([401,403].includes(r.http));}
  assert.equal((await request('/api/admin/bot-jobs')).http,404);
  assert.equal((await request('/api/niuren/admin-session',{method:'POST',actor:4,body:{}})).http,403);
  checks.push('bot admin API requires existing main-site SSO binding and allowlist; removed job API is not mounted');
  const bot=await ok('/api/admin/bots',{method:'POST',body:{nickname:'隔离测试机器人',bio:'仅测试',default_category_id:1,enabled:true}});assert.equal(bot.enabled,0);
  const [[botUser]]=await pool.execute('SELECT * FROM users WHERE id=?',[bot.user_id]);assert.equal(botUser.password,null);assert.equal(botUser.email,null);assert.equal(botUser.verified,0);
  const [[sessions]]=await pool.execute('SELECT COUNT(*) AS total FROM user_sessions WHERE user_id=?',[bot.user_id]);assert.equal(sessions.total,0);
  const publicBot=await ok('/api/users/'+botUser.user_id,{actor:null});assert.equal(publicBot.official_bot,1);assert(!('email'in publicBot));
  checks.push('bot creation is disabled, password/email NULL, no session, registry-backed public badge');
  assert.equal((await request('/api/auth/login',{method:'POST',actor:null,body:{user_id:botUser.user_id,password:'anything'}})).http,403);
  const fakeBotToken=jwt.sign({userId:bot.user_id},secret,{expiresIn:'1h'});tokens.bot=fakeBotToken;
  await pool.execute('INSERT INTO user_sessions (user_id,token,expires_at) VALUES (?,?,DATE_ADD(NOW(),INTERVAL 1 HOUR))',[bot.user_id,fakeBotToken]);
  await pool.execute('INSERT INTO niuren_sessions (token_hash,main_id,session_id) VALUES (?,?,?)',[createHash('sha256').update(fakeBotToken).digest('hex'),'main-owner','bot-session']);
  assert.equal((await request('/api/posts',{method:'POST',actor:'bot',body:{title:'伪造',content:'test'}})).http,401);
  assert.equal((await request('/api/niuren/admin-session',{method:'POST',actor:'bot',body:{}})).http,401);
  await pool.execute('DELETE FROM user_sessions WHERE user_id=?',[bot.user_id]);
  await pool.execute("INSERT INTO niuren_accounts (main_id,user_id) VALUES ('bot-map',?)",[bot.user_id]);
  const state='a'.repeat(64),ticket=jwt.sign({sub:'bot-map',sid:'bad-mapping',state,jti:randomBytes(10).toString('hex')},ssoSecret,{issuer:mainOrigin,audience:process.env.COMMUNITY_URL,expiresIn:'60s'});
  const callback=await fetch(origin+'/api/niuren/callback?ticket='+ticket,{headers:{Cookie:'niu_sso_state='+state},redirect:'manual'});assert.equal(callback.status,401);
  const [[afterSSO]]=await pool.execute('SELECT COUNT(*) AS total FROM user_sessions WHERE user_id=?',[bot.user_id]);assert.equal(afterSSO.total,0);
  const humanTicket=jwt.sign({sub:'main-owner',sid:'session-3',state,jti:randomBytes(10).toString('hex')},ssoSecret,{issuer:mainOrigin,audience:process.env.COMMUNITY_URL,expiresIn:'60s'});
  const humanCallback=await fetch(origin+'/api/niuren/callback?ticket='+humanTicket,{headers:{Cookie:'niu_sso_state='+state},redirect:'manual'});assert.equal(humanCallback.status,303);
  checks.push('bot cannot password-login, authenticate injected user session, obtain admin JWT, or use mapped SSO');
  assert.equal((await request('/api/users/'+botUser.user_id,{method:'PUT',actor:3,body:{nickname:'篡改公开ID'}})).http,403);
  assert.equal((await request('/api/admin/users/%30'+bot.user_id,{method:'PUT',body:{nickname:'编码旁路'}})).http,403);
  assert.equal((await request('/api/admin/users/'+bot.user_id,{method:'PUT',body:{password:'bad',email:'bad@test.invalid'}})).http,403);
  assert.equal((await request('/api/admin/users',{method:'DELETE',body:{ids:[bot.user_id]}})).http,403);
  assert.equal((await request('/api/admin/sessions',{method:'POST',body:{user_id:bot.user_id,token:'bad'}})).http,403);
  const bypass=await request('/api/admin/posts',{method:'POST',body:{user_id:bot.user_id,title:'旁路',content:'拒绝',category_id:1,status:0}});assert.equal(bypass.http,403);
  // A real person's numeric public account must not be confused with a bot's internal auto ID.
  const [numericUser]=await pool.execute('INSERT INTO users (user_id,nickname,password,email) VALUES (?,?,NULL,NULL)',[String(bot.user_id),'数字账号居民']);
  tokens.numeric=jwt.sign({userId:numericUser.insertId},secret,{expiresIn:'1h'});
  await pool.execute('INSERT INTO user_sessions (user_id,token,expires_at) VALUES (?,?,DATE_ADD(NOW(),INTERVAL 1 HOUR))',[numericUser.insertId,tokens.numeric]);
  await pool.execute('INSERT INTO niuren_accounts (main_id,user_id) VALUES (?,?)',['numeric-main',numericUser.insertId]);
  await pool.execute('INSERT INTO niuren_sessions (token_hash,main_id,session_id) VALUES (?,?,?)',[createHash('sha256').update(tokens.numeric).digest('hex'),'numeric-main','numeric-session']);
  assert.equal((await request('/api/users/'+bot.user_id,{method:'PUT',actor:'numeric',body:{nickname:'数字账号可正常修改'}})).http,200);
  checks.push('profile, generic admin user/session CRUD and ordinary post author bypasses are blocked');
  const body={title:'机器人内容',content:'直接推送发布',category_id:1,tags:['测试'],images:[]};
  async function createDraft(change={}){return ok('/api/admin/bot-drafts',{method:'POST',body:{bot_id:bot.id,body:{...body,...change}}})}
  async function settings(values={}){const current=await ok('/api/admin/bot-settings');return ok('/api/admin/bot-settings',{method:'PUT',body:{...current,pause_all:false,daily_publish_limit:100,max_posts_per_bot_per_day:100,...values}})}
  // Seed pre-upgrade drafts directly; the new HTTP save endpoint publishes atomically.
  async function legacyDraft(change={},status='draft'){
    const content={...body,type:1,imageDescriptions:{},...change};content.imageDescriptions=Object.fromEntries(content.images.map(url=>[url,content.imageDescriptions[url]??null]));const revision=randomUUID();
    const [inserted]=await pool.execute('INSERT INTO niuren_bot_drafts (bot_id,revision_id,status,created_by) VALUES (?,?,?,?)',[bot.id,revision,status,admin.id]);
    const {digest}=require('./niuren-bots.cjs');
    await pool.execute('INSERT INTO niuren_bot_draft_revisions (revision_id,draft_id,title,content,category_id,body,content_hash,created_by,status) VALUES (?,?,?,?,?,?,?,?,?)',[revision,inserted.insertId,content.title,content.content,content.category_id,JSON.stringify(content),digest(content),admin.id,status]);
    return {id:inserted.insertId,revision_id:revision};
  }
  assert.equal((await request('/api/admin/bot-drafts',{method:'POST',body:{bot_id:bot.id,body}})).http,423);
  const [[noPosts]]=await pool.execute('SELECT COUNT(*) AS total FROM posts WHERE user_id=?',[bot.user_id]);assert.equal(noPosts.total,0);
  await ok('/api/admin/bots/'+bot.id,{method:'PUT',body:{enabled:true}});await settings();
  const d=await createDraft();assert.equal(d.status,'published');assert(d.post_id);
  assert.equal((await ok('/api/posts/'+d.post_id,{actor:null})).status,0);
  const detail=await ok('/api/admin/bot-drafts/'+d.id);assert.equal(detail.reviews.length,0);assert.equal(detail.current.safety_result,null);
  for(const action of ['submit','approve','reject','resume'])assert.equal((await request(`/api/admin/bot-drafts/${d.id}/${action}`,{method:'POST',body:{revision_id:d.revision_id}})).http,404);
  assert.equal((await request('/api/admin/bot-drafts/'+d.id,{method:'PUT',body:{revision_id:d.revision_id,body:{title:'不能改已发布版本'}}})).http,409);
  checks.push('saving publishes immediately with no draft approval records; removed review endpoints return 404');
  const legacy=await legacyDraft();
  const changed=await ok('/api/admin/bot-drafts/'+legacy.id,{method:'PUT',body:{revision_id:legacy.revision_id,body:{title:'新版本直接发布'}}});assert.equal(changed.status,'published');assert.notEqual(changed.revision_id,legacy.revision_id);
  assert.equal((await request(`/api/admin/bot-drafts/${legacy.id}/publish`,{method:'POST',body:{revision_id:legacy.revision_id}})).http,409);
  const versions=await ok('/api/admin/bot-drafts/'+legacy.id);assert.equal(versions.versions.length,2);assert(versions.versions.some(v=>v.status==='superseded'));
  checks.push('saving a legacy draft publishes a new revision; stale revisions remain blocked');
  const png=await require('sharp')({create:{width:64,height:48,channels:3,background:'#65785a'}}).png().toBuffer(),form=new FormData();form.append('file',new Blob([png],{type:'image/png'}),'test.png');
  const image=(await ok('/api/admin/bot-media/single',{method:'POST',form})).url;
  await ok('/api/admin/bots/'+bot.id,{method:'PUT',body:{nickname:'测试机器人已更新',bio:'更新后的简介',avatar:image}});
  assert.equal((await ok('/api/users/'+botUser.user_id,{actor:null})).avatar,image);
  const postDraft=await legacyDraft({images:[image],imageDescriptions:{[image]:'配图'}});
  const published=await Promise.all(Array.from({length:8},()=>request(`/api/admin/bot-drafts/${postDraft.id}/publish`,{method:'POST',body:{revision_id:postDraft.revision_id}})));
  assert(published.every(r=>r.code===200),JSON.stringify(published));assert.equal(new Set(published.map(r=>r.data.post_id)).size,1);const postId=published[0].data.post_id;
  const [[links]]=await pool.execute('SELECT COUNT(*) AS total FROM niuren_bot_publications WHERE draft_id=?',[postDraft.id]);assert.equal(links.total,1);
  const publicPost=await ok('/api/posts/'+postId,{actor:null});assert.equal(publicPost.official_bot,1);assert.equal(publicPost.status,0);
  const [[versionActor]]=await pool.execute('SELECT actor_kind FROM niuren_post_versions WHERE post_id=?',[postId]);assert.equal(versionActor.actor_kind,'bot_service');
  const [[jobs]]=await pool.execute('SELECT COUNT(*) AS total FROM niuren_moderation_jobs WHERE post_id=?',[postId]);assert.equal(jobs.total,0);assert.equal(imageCalls,0);
  checks.push('eight concurrent direct publishes create one official post, without machine jobs or provider calls');
  textRisk='medium';const risky=await createDraft({content:'无需内容审核'});assert.equal(risky.status,'published');textRisk='none';
  const oldEnabled=moderation.config.enabled;moderation.config.enabled=false;assert.equal((await createDraft()).status,'published');moderation.config.enabled=oldEnabled;
  checks.push('direct publishing does not depend on machine verdicts or moderation configuration');
  // Exercise both real keyword patrol paths; direct publications have no
  // machine jobs even while cloud moderation is enabled for ordinary users.
  const patrol=require('./scripts/local-sensitive-word-check');
  assert(await patrol.loadSensitiveWords());
  const keyword=patrol.getSensitiveWordsSnapshot().find(word=>word.length>1&&word.length<=50&&!/[<>\x00-\x1f]/.test(word));
  assert(keyword,'keyword fixture must come from the real local dictionary');
  const patrolDraft=await createDraft({title:'巡检回归 '+keyword,content:'正文 '+keyword,tags:[keyword]});
  const [ordinaryPatrol]=await pool.execute('INSERT INTO posts (user_id,title,content,status,type) VALUES (?,?,?,0,1)',[4,'普通用户巡检 '+keyword,'正文 '+keyword]);
  for(const enabled of [true,false]){
    moderation.config.enabled=enabled;
    assert.equal(await moderation.isCurrentApproved(pool,patrolDraft.post_id),true);
    await patrol.checkTagNames(pool);await patrol.checkPostContent(pool);
    assert.equal((await ok('/api/posts/'+patrolDraft.post_id,{actor:null})).status,0);
    const [[pending]]=await pool.execute('SELECT COUNT(*) AS total FROM audit WHERE type=3 AND target_id=? AND status=0',[patrolDraft.post_id]);assert.equal(pending.total,0);
  }
  const [[ordinaryStatus]]=await pool.execute('SELECT status FROM posts WHERE id=?',[ordinaryPatrol.insertId]);assert.equal(ordinaryStatus.status,2);
  moderation.config.enabled=oldEnabled;
  const [[noJob]]=await pool.execute('SELECT COUNT(*) AS total FROM niuren_moderation_jobs WHERE post_id=?',[patrolDraft.post_id]);assert.equal(noJob.total,0);
  // A registration alone cannot exempt a mismatched author/version or an
  // explicitly rejected/reported post. These changes are isolated test data.
  const [[patrolPost]]=await pool.execute('SELECT user_id FROM posts WHERE id=?',[patrolDraft.post_id]);
  await pool.execute('UPDATE posts SET user_id=? WHERE id=?',[4,patrolDraft.post_id]);
  assert.equal(await moderation.isCurrentApproved(pool,patrolDraft.post_id),false);
  await pool.execute('UPDATE posts SET user_id=?,status=2 WHERE id=?',[patrolPost.user_id,patrolDraft.post_id]);
  assert.equal(await moderation.isCurrentApproved(pool,patrolDraft.post_id),false);
  await pool.execute('UPDATE posts SET status=0 WHERE id=?',[patrolDraft.post_id]);
  await pool.execute("UPDATE niuren_bot_drafts SET status='superseded' WHERE id=?",[patrolDraft.id]);
  assert.equal(await moderation.isCurrentApproved(pool,patrolDraft.post_id),false);
  await pool.execute("UPDATE niuren_bot_drafts SET status='published' WHERE id=?",[patrolDraft.id]);
  checks.push('real title/content and tag patrols preserve direct publications with cloud moderation on/off; mismatched author, draft and pending status retain review');
  const mediaDraft=await legacyDraft({images:[image]});const file=media.store().localPath(image.slice('/api/files/'.length));
  const originalBytes=await fs.readFile(file);const bytes=Buffer.from(originalBytes);bytes[20]^=1;await fs.writeFile(file,bytes);
  assert.equal((await request(`/api/admin/bot-drafts/${mediaDraft.id}/publish`,{method:'POST',body:{revision_id:mediaDraft.revision_id}})).http,409);await fs.writeFile(file,originalBytes);
  const policy=moderation.config.policyHash;moderation.config.policyHash='changed-policy';
  assert.equal((await ok(`/api/admin/bot-drafts/${mediaDraft.id}/publish`,{method:'POST',body:{revision_id:mediaDraft.revision_id}})).status,'published');moderation.config.policyHash=policy;
  checks.push('file integrity remains enforced without requiring a machine policy or safety result');
  const pauseDraft=await legacyDraft();await settings({pause_all:true});
  assert.equal((await request(`/api/admin/bot-drafts/${pauseDraft.id}/publish`,{method:'POST',body:{revision_id:pauseDraft.revision_id}})).http,423);await settings();
  await ok('/api/admin/bots/'+bot.id,{method:'PUT',body:{enabled:false}});assert.equal((await request(`/api/admin/bot-drafts/${pauseDraft.id}/publish`,{method:'POST',body:{revision_id:pauseDraft.revision_id}})).http,423);await ok('/api/admin/bots/'+bot.id,{method:'PUT',body:{enabled:true}});
  checks.push('global pause and bot disabling block publication without requiring review to retry');
  const counts=async()=>{const [[row]]=await pool.execute('SELECT (SELECT COUNT(*) FROM posts) AS posts,(SELECT COUNT(*) FROM niuren_post_versions) AS versions,(SELECT COUNT(*) FROM niuren_bot_drafts) AS drafts,(SELECT COUNT(*) FROM niuren_bot_publications) AS publications,(SELECT COUNT(*) FROM niuren_post_requests) AS requests,(SELECT COUNT(*) FROM audit) AS audits');return row};
  const beforeFail=await counts();await pool.query("CREATE TRIGGER bot_fail BEFORE INSERT ON niuren_bot_publications FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='injected publication failure'");
  assert.equal((await request('/api/admin/bot-drafts',{method:'POST',body:{bot_id:bot.id,body}})).http,500);
  assert.deepEqual(await counts(),beforeFail);await pool.query('DROP TRIGGER bot_fail');
  checks.push('a publication failure rolls back the saved draft, post, version, audit, request and publication link together');
  await settings({daily_publish_limit:0});assert.equal((await request(`/api/admin/bot-drafts/${pauseDraft.id}/publish`,{method:'POST',body:{revision_id:pauseDraft.revision_id}})).http,429);
  await settings({max_posts_per_bot_per_day:0});assert.equal((await request('/api/admin/bot-drafts',{method:'POST',body:{bot_id:bot.id,body}})).http,429);await settings();
  checks.push('global and per-bot daily quotas remain enforced under the settings lock');
  const racingDraft=await legacyDraft();const pauseConnection=await pool.getConnection();await pauseConnection.beginTransaction();await pauseConnection.execute('SELECT id FROM niuren_bot_settings WHERE id=1 FOR UPDATE');
  const waitingPublish=request(`/api/admin/bot-drafts/${racingDraft.id}/publish`,{method:'POST',body:{revision_id:racingDraft.revision_id}});
  await pauseConnection.execute('UPDATE niuren_bot_settings SET pause_all=1,version=version+1 WHERE id=1');await pauseConnection.commit();pauseConnection.release();assert.equal((await waitingPublish).http,423);await settings();
  checks.push('a committed global pause fences a waiting publication');
  await pool.execute('UPDATE categories SET is_enabled=0 WHERE id=1');assert.equal((await request('/api/admin/bot-drafts',{method:'POST',body:{bot_id:bot.id,body}})).http,400);await pool.execute('UPDATE categories SET is_enabled=1 WHERE id=1');
  const otherForm=new FormData();otherForm.append('file',new Blob([png],{type:'image/png'}),'user.png');const userImage=(await ok('/api/upload/single',{method:'POST',actor:4,form:otherForm})).url;
  assert.equal((await request('/api/admin/bot-drafts',{method:'POST',body:{bot_id:bot.id,body:{...body,images:[userImage]}}})).http,403);
  checks.push('disabled categories and unowned user media remain blocked');
  const humanPost=await ok('/api/posts',{method:'POST',actor:4,body:{...body,official_bot:1,verified:1}});assert.equal((await ok('/api/posts/'+humanPost.id,{actor:4})).official_bot,0);assert.equal((await request('/api/posts/'+humanPost.id,{actor:null})).http,404);
  await ok('/api/admin/posts-audit/'+humanPost.id+'/approve',{method:'PUT',body:{}});assert.equal((await ok('/api/posts/'+humanPost.id,{actor:null})).official_bot,0);
  const [[privateBotUser]]=await pool.execute('SELECT password,email FROM users WHERE id=?',[bot.user_id]);assert.equal(privateBotUser.password,null);assert.equal(privateBotUser.email,null);
  checks.push('ordinary human submissions retain review and cannot forge a bot badge');
  mainActive=false;assert.equal((await request('/api/admin/bots')).http,401);mainActive=true;
  checks.push('main-site revocation invalidates robot management immediately through the existing bridge');
  if(ui){
    const {createServer}=await import(pathToFileURL(path.join(front,'node_modules/vite/dist/node/index.js')).href);
    process.chdir(front);
    vite=await createServer({root:front,configFile:path.join(front,'vite.config.js'),server:{host:'127.0.0.1',port:0,proxy:{'/api':{target:origin,changeOrigin:true}}},logLevel:'error'});await vite.listen();const uiOrigin='http://127.0.0.1:'+vite.httpServer.address().port;
    const {chromium}=createRequire(path.join(root,'package.json'))('playwright');browser=await chromium.launch({headless:true});
    const context=await browser.newContext({viewport:{width:1440,height:1000}});await context.route('**/*',route=>new URL(route.request().url()).hostname==='127.0.0.1'?route.continue():route.abort());
    await context.addInitScript(({token,admin,userToken})=>{localStorage.setItem('admin_token',token);localStorage.setItem('admin_info',JSON.stringify(admin));localStorage.setItem('token',userToken)},{token:tokens.main,admin,userToken:tokens[3]});
    const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(uiOrigin+'/admin/bots');await page.getByRole('button',{name:'创建机器人',exact:true}).waitFor();
    await page.getByRole('button',{name:'创建机器人',exact:true}).click();await page.getByLabel('昵称',{exact:true}).fill('浏览器测试机器人');await page.getByLabel('简介',{exact:true}).fill('只存在于隔离测试库');await page.getByRole('dialog',{name:'创建机器人',exact:true}).getByRole('button',{name:'创建机器人',exact:true}).click();await page.getByText('浏览器测试机器人',{exact:true}).first().waitFor();await page.getByRole('tab',{name:'Workflow 接入',exact:true}).click();await page.getByText('允许的 Workflow',{exact:true}).waitFor();await page.getByLabel('Workflow ID',{exact:true}).fill('browser-workflow');await page.getByLabel('显示名称',{exact:true}).fill('浏览器 Workflow');await page.getByRole('button',{name:'创建凭据',exact:true}).click();await page.getByRole('status').filter({hasText:'新 API 密钥'}).waitFor();
    await page.screenshot({path:path.join(artifacts,'accounts-desktop.png'),fullPage:true});
    await page.getByRole('dialog',{name:'编辑机器人',exact:true}).getByRole('button',{name:'关闭',exact:true}).last().click();await page.getByRole('link',{name:'内容草稿',exact:true}).first().click();await page.getByRole('button',{name:'创建内容草稿',exact:true}).click();await page.getByLabel('标题',{exact:true}).fill('浏览器草稿');await page.getByLabel('正文',{exact:true}).fill('后台保存后直接发布');
    await page.locator('.bot-form .dropdown-toggle').nth(0).click();await page.locator('.bot-form .dropdown-option').filter({hasText:'测试机器人已更新'}).click();await page.locator('.bot-form .dropdown-toggle').nth(1).click();await page.locator('.bot-form .dropdown-option').first().click();
    await page.getByRole('button',{name:'保存并发布',exact:true}).click();await page.getByRole('link',{name:'查看正式帖子',exact:true}).waitFor();
    assert.equal(await page.getByRole('button',{name:/提交审核|批准当前版本|人工审批通过/}).count(),0);
    const uiLegacy=await legacyDraft({title:'历史草稿直接发布'});
    await page.goto(uiOrigin+'/admin/bot-drafts?draft_id='+uiLegacy.id);
    await page.getByRole('button',{name:'直接发布当前版本',exact:true}).click();await page.getByRole('link',{name:'查看正式帖子',exact:true}).waitFor();
    assert.equal((await ok('/api/admin/bot-drafts/'+uiLegacy.id)).status,'published');
    await page.screenshot({path:path.join(artifacts,'draft-published-desktop.png'),fullPage:true});await page.setViewportSize({width:390,height:844});await page.goto(uiOrigin+'/admin/bots');await page.getByRole('button',{name:'保存全局设置'}).waitFor();assert(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth));await page.screenshot({path:path.join(artifacts,'settings-mobile.png'),fullPage:true});await page.locator('.mobile-theme-toggle-btn').click();await page.screenshot({path:path.join(artifacts,'settings-mobile-theme.png'),fullPage:true});
    await page.goto(uiOrigin+'/user/'+botUser.user_id);await page.locator('.user-nickname .official-bot-badge').waitFor();await page.locator('.contentlist .official-bot-badge').first().waitFor();await page.screenshot({path:path.join(artifacts,'bot-profile-mobile.png'),fullPage:true});
    assert.deepEqual(errors,[]);await context.close();
    const local=await browser.newContext();await local.addInitScript(token=>{localStorage.setItem('admin_token',token);localStorage.setItem('admin_info',JSON.stringify({id:9,username:'local-admin'}))},tokens.local);const forbidden=await local.newPage();await forbidden.goto(uiOrigin+'/admin/bots');await forbidden.locator('[role=alert]').waitFor();assert.equal(await forbidden.getByRole('button',{name:'创建机器人',exact:true}).count(),0);await local.close();
    checks.push('browser: existing AdminLayout menu, bot/Workflow key management, save-and-publish, legacy draft direct publication, mobile settings/profile badge, local admin denial');
  }
  const {runIngressChecks}=await import('./community-bot-ingress-checks.mjs');checks.push(...await runIngressChecks({pool,request,ok,source,socket,setTextRisk:value=>{textRisk=value}}));
  await ok('/api/admin/bots/'+bot.id+'/retire',{method:'POST',body:{}});assert.equal((await request('/api/admin/bots/'+bot.id,{method:'PUT',body:{enabled:true}})).http,409);assert.equal((await ok('/api/posts/'+postId,{actor:null})).official_bot,1);
  const [[audit]]=await pool.execute("SELECT COUNT(*) AS total FROM niuren_admin_audit_log WHERE action='draft.publish'");assert(audit.total>=1);checks.push('retirement preserves history and bot badge; account/pause/direct-publish actions are audited');
  const report={mysql:mysqlVersion.version,passed:checks.length,ui,checks};await fs.writeFile(path.join(artifacts,'results.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report,null,2));
}finally{
  if(browser)await browser.close();if(vite)await vite.close();process.chdir(root);if(server)await new Promise(r=>server.close(r));if(mainServer)await new Promise(r=>mainServer.close(r));if(pool)await pool.end();await connection.query('DROP DATABASE IF EXISTS `'+database+'`');await connection.end();await fs.rm(directory,{recursive:true,force:true});
}
