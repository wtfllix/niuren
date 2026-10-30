import { describe, it, expect, vi } from 'vitest';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { createPublication, actorFromRequest, STATUS, mediaKey, transaction } = require('../deploy/community/publication.cjs');
const user = { kind:'user',id:'3' }, admin = { kind:'admin',id:'9' };
const body = { title:'一起开黑',content:'正文',category_id:1,tags:['PUBG'] };
// Strict SQL model: rejects any unhandled statement; snapshots transaction state for rollback.
// Real row locks and HTTP wiring are tested separately with the isolated MySQL harness.
function fixture() {
  let state = { posts:[], versions:[], events:[], requests:[], images:[], videos:[], tags:[], links:[], audits:[], owners:[], media:[], queued:[] };
  let backup;
  const execute = vi.fn(async (sql, v = []) => {
    if (/^SELECT id FROM (users|admin|categories)/.test(sql)) return [[{id:v[0]}]];
    if (sql.startsWith('INSERT INTO niuren_post_requests')) { if (!state.requests.find(r=>r.key===v[2])) state.requests.push({key:v[2],request_hash:v[3]}); return [{affectedRows:1}]; }
    if (sql.startsWith('SELECT request_hash,result')) return [[state.requests.find(r=>r.key===v[2])]];
    if (sql.startsWith('UPDATE niuren_post_requests SET result')) { state.requests.find(r=>r.key===v[3]).result=v[0]; return [{}]; }
    if (sql.startsWith('SELECT * FROM posts')) return [[state.posts.find(p=>String(p.id)===String(v[0]))].filter(Boolean)];
    if (sql.startsWith('SELECT status FROM posts')) return [[state.posts.find(p=>String(p.id)===String(v[0]))].filter(Boolean)];
    if (sql.startsWith('INSERT INTO posts ')) { const id=state.posts.length+1; state.posts.push({id,user_id:v[0],title:v[1],content:v[2],category_id:v[3],status:v[4],type:v[5]}); return [{insertId:id}]; }
    if (sql.startsWith('UPDATE posts SET title=')) { Object.assign(state.posts.find(p=>String(p.id)===String(v[5])),{title:v[0],content:v[1],category_id:v[2],status:v[3],type:v[4]}); return [{}]; }
    if (sql.startsWith('UPDATE posts SET status=3')) { state.posts.find(p=>String(p.id)===String(v[0])).status=3; return [{}]; }
    if (sql.startsWith('SELECT image_url,description')) return [state.images.filter(i=>String(i.post_id)===String(v[0]))];
    if (sql.startsWith('SELECT video_url,cover_url')) return [state.videos.filter(i=>String(i.post_id)===String(v[0]))];
    if (sql.startsWith('SELECT t.id,t.name')) return [state.links.filter(i=>String(i.post_id)===String(v[0])).map(i=>state.tags.find(t=>t.id===i.tag_id))];
    for (const [table,prop] of [['post_images','images'],['post_videos','videos'],['post_tags','links']]) if (sql.startsWith(`DELETE FROM ${table} `)) { state[prop]=state[prop].filter(i=>String(i.post_id)!==String(v[0])); return [{}]; }
    if (sql.startsWith('INSERT INTO post_images ')) { state.images.push({post_id:v[0],image_url:v[1],description:v[2]}); return [{}]; }
    if (sql.startsWith('INSERT INTO post_videos ')) { state.videos.push({post_id:v[0],video_url:v[1],cover_url:v[2]}); return [{}]; }
    if (sql.startsWith('INSERT INTO post_tags ')) { state.links.push({post_id:v[0],tag_id:v[1]}); return [{}]; }
    if (sql.startsWith('INSERT INTO tags ')) { if (!state.tags.find(t=>t.name===v[0])) state.tags.push({id:state.tags.length+1,name:v[0],use_count:0}); return [{}]; }
    if (sql.startsWith('SELECT id FROM tags')) return [[state.tags.find(t=>t.name===v[0])]];
    if (sql.startsWith('UPDATE tags SET use_count=')) { state.tags.find(t=>t.id===v[0]).use_count+=sql.includes('GREATEST') ? -1 : 1; return [{}]; }
    if (sql.startsWith('INSERT INTO niuren_post_versions')) { state.versions.push({post_id:v[0],revision:v[1],snapshot:JSON.parse(v[5])}); return [{}]; }
    if (sql.startsWith('SELECT revision FROM niuren_post_versions')) return [[state.versions.filter(i=>i.post_id===v[0]).at(-1)].filter(Boolean)];
    if (sql.startsWith('INSERT INTO niuren_post_events')) { state.events.push({action:v[4],revision:v[1]}); return [{}]; }
    if (sql.startsWith('UPDATE audit SET')) { state.audits=state.audits.map(a=>({...a,status:2})); return [{}]; }
    if (sql.startsWith('INSERT INTO audit ')) { state.audits.push({post_id:v[0],status:0}); return [{}]; }
    if (sql.startsWith('SELECT content_type,retired_at')) return [[state.media.find(m=>m.media_key===v[0])].filter(Boolean)];
    if (sql.startsWith('SELECT actor_kind,actor_id')) return [[state.owners.find(m=>m.media_key===v[0])].filter(Boolean)];
    throw new Error('Unhandled SQL: '+sql);
  });
  const db = {execute,beginTransaction:vi.fn(async()=>{backup=structuredClone(state)}),commit:vi.fn(),rollback:vi.fn(async()=>{state=backup}),release:vi.fn()};
  const pool={getConnection:async()=>db};
  const moderation={enqueue:vi.fn(async(db,id)=>{state.queued.push(id)}),supersede:vi.fn(),approveInTransaction:vi.fn(async(db,id)=>{state.posts.find(p=>String(p.id)===String(id)).status=0;return {code:200}})};
  const sanitizeContent=vi.fn(s=>s.replace(/<script>.*?<\/script>/g,''));
  return {get state(){return state},db,pool,moderation,sanitizeContent,service:createPublication({pool,moderation,sanitizeContent})};
}
describe('V1-A identity and validation',()=>{
  it('defines rejected=3 and forbids JWT-derived bot identities',()=>{
    expect(STATUS).toEqual({PUBLISHED:0,DRAFT:1,PENDING:2,REJECTED:3});
    expect(actorFromRequest({user:{id:3}},'user')).toEqual(user);
    expect(actorFromRequest({user:{id:9,adminId:9,type:'admin'}},'admin')).toEqual(admin);
    for (const [req,kind] of [[{user:{id:3}},'bot_service'],[{user:{id:3}},'admin'],[{user:{id:3,type:'admin',adminId:3}},'user']]) expect(()=>actorFromRequest(req,kind)).toThrow();
  });
  it.each(['bot_service','moderation','unknown'])('rejects reserved/untrusted service kind %s', async kind=>{
    const s=fixture(); await expect(s.service.create({kind,id:'3'},body)).rejects.toMatchObject({code:403}); expect(s.state.posts).toHaveLength(0);
  });
  it.each([{title:''},{title:'x'.repeat(201)},{content:7},{content:'x'.repeat(60001)},{tags:['<script>']},{tags:Array(21).fill('x')},{type:8},{images:'url'}])('rejects invalid post %j',async change=>{
    const s=fixture();await expect(s.service.create(user,{...body,...change})).rejects.toMatchObject({code:400});expect(s.state.posts).toHaveLength(0);expect(s.db.rollback).toHaveBeenCalledOnce();
  });
  it('allows an empty draft while keeping it private',async()=>{const s=fixture();await s.service.create(user,{status:1});expect(s.state.posts[0]).toMatchObject({status:1,title:'',content:''});expect(s.state.audits).toHaveLength(0)});
  it('rejects foreign media and ambiguous URLs',()=>{for(const value of ['https://evil.test/api/files/images/a.png','/api/files/images/a.png?x=1','/api/files/images/a.png#x','/api/files/images/../a.png'])expect(()=>mediaKey(value,'images',{})).toThrow()});
});
describe('V1-A transactional publication',()=>{
  it('creates a content version, audit, event and moderation task atomically',async()=>{
    const s=fixture();expect(await s.service.create(user,{...body,status:0})).toMatchObject({code:200,data:{id:1}});
    expect(s.state.posts[0].status).toBe(2);expect(s.state.versions).toHaveLength(1);expect(s.state.events.map(e=>e.action)).toEqual(['create','submit']);expect(s.state.audits).toHaveLength(1);expect(s.moderation.enqueue).toHaveBeenCalledOnce();expect(s.db.commit).toHaveBeenCalledOnce();
  });
  it('uses the existing content security filter for users and administrators',async()=>{for(const actor of [user,admin]){const s=fixture();await s.service.create(actor,{...body,user_id:3,content:'<script>bad()</script>safe'});expect(s.sanitizeContent).toHaveBeenCalledWith('<script>bad()</script>safe');expect(s.state.posts[0].content).toBe('safe')}});
  it('deduplicates an identical request and rejects key reuse for different content',async()=>{
    const s=fixture();const first=await s.service.create(user,body,'request-1');expect(await s.service.create(user,body,'request-1')).toEqual(first);expect(s.state.posts).toHaveLength(1);expect(s.state.versions).toHaveLength(1);
    await expect(s.service.create(user,{...body,title:'changed'},'request-1')).rejects.toMatchObject({code:409});expect(s.state.posts).toHaveLength(1);
  });
  it('keeps tag usage stable and creates a new revision on edit/re-review',async()=>{const s=fixture();await s.service.create(user,body);await s.service.update(user,'1',{title:'新标题'});expect(s.state.tags[0].use_count).toBe(1);expect(s.state.versions).toHaveLength(2);expect(s.state.versions[0].revision).not.toBe(s.state.versions[1].revision);expect(s.state.posts[0].status).toBe(2)});
  it('refuses a non-owner edit',async()=>{const s=fixture();await s.service.create(user,body);await expect(s.service.update({kind:'user',id:'4'},'1',body)).rejects.toMatchObject({code:403});expect(s.state.versions).toHaveLength(1)});
  it('makes explicit administrator publication use the common in-transaction approval',async()=>{const s=fixture();await s.service.create(admin,{...body,user_id:3,status:0});expect(s.moderation.approveInTransaction).toHaveBeenCalledWith(s.db,'1','9');expect(s.state.posts[0].status).toBe(0)});
  it('keeps administrator submissions private unless approval is explicit',async()=>{const s=fixture();await s.service.create(admin,{...body,user_id:3});expect(s.state.posts[0].status).toBe(2);expect(s.moderation.approveInTransaction).not.toHaveBeenCalled()});
  it('rejects a pending post to status=3 and permits resubmission with a fresh version',async()=>{const s=fixture();await s.service.create(user,body);await s.service.reject(admin,'1');expect(s.state.posts[0].status).toBe(3);await s.service.submit(user,'1',{title:'修改'});expect(s.state.posts[0].status).toBe(2);expect(s.state.versions).toHaveLength(2)});
  it('does not allow ordinary users to approve or reject',async()=>{const s=fixture();await expect(s.service.approve(user,'1')).rejects.toMatchObject({code:403});await expect(s.service.reject(user,'1')).rejects.toMatchObject({code:403})});
  it.each(['audit','niuren_post_versions','post_tags','niuren_post_events'])('rolls back the complete post on a failure writing %s',async table=>{
    const s=fixture();const normal=s.db.execute.getMockImplementation();s.db.execute.mockImplementation(async(sql,v)=>{if(sql.startsWith('INSERT INTO '+table+' '))throw new Error('injected database failure');return normal(sql,v)});
    await expect(s.service.create(user,body,'rollback-key')).rejects.toThrow('injected');expect(s.state.posts).toHaveLength(0);expect(s.state.versions).toHaveLength(0);expect(s.state.requests).toHaveLength(0);expect(s.db.commit).not.toHaveBeenCalled();expect(s.db.release).toHaveBeenCalledOnce();
  });
  it('rolls back if queue insertion fails',async()=>{const s=fixture();s.moderation.enqueue.mockRejectedValue(new Error('queue failure'));await expect(s.service.create(user,body)).rejects.toThrow('queue failure');expect(s.state.posts).toHaveLength(0);expect(s.state.tags).toHaveLength(0)});
  it('requires registered media belonging to the execution identity',async()=>{const s=fixture();const url='/api/files/images/test.png';s.state.media.push({media_key:'images/test.png',content_type:'image/png'});await expect(s.service.create(user,{...body,images:[url]})).rejects.toMatchObject({code:403});s.state.owners.push({media_key:'images/test.png',actor_kind:'user',actor_id:'3'});await s.service.create(user,{...body,images:[url]});expect(s.state.images[0].image_url).toBe(url)});
  it('checks ownership for inline image references too',async()=>{const s=fixture();await expect(s.service.create(user,{...body,content:'<img src="/api/files/images/test.png">'})).rejects.toMatchObject({code:400})});
  it('edits a video title without undefined variables, retaining both media references',async()=>{const s=fixture();s.state.posts.push({id:1,user_id:3,title:'video',content:'content',type:2,status:0,category_id:1});s.state.videos.push({post_id:'1',video_url:'/api/files/videos/old.mp4',cover_url:'/api/files/images/old.png'});await s.service.update(user,'1',{title:'new title'});expect(s.state.videos[0]).toMatchObject({video_url:'/api/files/videos/old.mp4',cover_url:'/api/files/images/old.png'});expect(s.state.posts[0].status).toBe(2)});
  it('preserves an original error when rollback also fails and always releases',async()=>{const db={beginTransaction:vi.fn(),rollback:vi.fn().mockRejectedValue(new Error('rollback')),release:vi.fn()};await expect(transaction({getConnection:async()=>db},()=>{throw new Error('original')})).rejects.toThrow('original');expect(db.release).toHaveBeenCalledOnce()});
});
