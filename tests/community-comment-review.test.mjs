import {describe,it,expect,vi} from 'vitest';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {createCommentReview}=require('../deploy/community/comment-review.cjs');
// Model the exclusive comment row lock with independent connections and rollback state.
function fixture(status=0){
 let state={comment:{id:1,post_id:7,status},count:status===1?1:0,audit:0};let tail=Promise.resolve();
 const connections=[];
 const pool={getConnection:async()=>{
  let unlock,backup;
  const db={beginTransaction:vi.fn(),commit:vi.fn(),rollback:vi.fn(async()=>{if(backup)state=backup}),release:vi.fn(()=>unlock?.()),execute:vi.fn(async(sql,v)=>{
   if(sql.startsWith('SELECT id,post_id,status')){const prior=tail;tail=new Promise(r=>unlock=r);await prior;backup=structuredClone(state);return [[{...state.comment}]]}
   if(sql.startsWith('UPDATE comments SET status'))state.comment.status=1;
   else if(sql.startsWith('UPDATE comments SET content')){state.comment.status=2;state.comment.content=v[0]}
   else if(sql.startsWith('UPDATE posts SET comment_count'))state.count=Math.max(0,state.count+v[0]);
   else if(sql.startsWith('UPDATE audit SET'))state.audit=v[0];
   else throw new Error('Unexpected SQL '+sql);
   return [{affectedRows:1}];
  })};connections.push(db);return db;
 }};
 return {get state(){return state},connections,review:createCommentReview(pool)};
}
const admin={kind:'admin',id:'9'};
describe('V1-A comment review transaction and contention',()=>{
 it('counts concurrent approvals only once',async()=>{const s=fixture();await Promise.all(Array.from({length:20},()=>s.review(admin,'1',true)));expect(s.state.count).toBe(1);expect(s.state.comment.status).toBe(1);expect(s.connections.every(db=>db.commit.mock.calls.length===1&&db.release.mock.calls.length===1)).toBe(true)});
 it('subtracts concurrent rejections only once',async()=>{const s=fixture(1);await Promise.all(Array.from({length:20},()=>s.review(admin,'1',false)));expect(s.state.count).toBe(0);expect(s.state.comment.status).toBe(2)});
 it('never resurrects a rejected comment under approve/reject contention',async()=>{const s=fixture();await Promise.all([s.review(admin,'1',false),s.review(admin,'1',true)]);expect(s.state.count).toBe(0);expect(s.state.comment.status).toBe(2)});
 it('rolls back content, status and count when audit persistence fails',async()=>{const s=fixture(1);const promise=s.review(admin,'1',false);await Promise.resolve();const db=s.connections[0],original=db.execute.getMockImplementation();db.execute.mockImplementation((sql,v)=>{if(sql.startsWith('UPDATE audit SET'))throw new Error('audit failure');return original(sql,v)});await expect(promise).rejects.toThrow('audit failure');expect(s.state).toMatchObject({count:1,comment:{status:1}});expect(db.rollback).toHaveBeenCalledOnce();expect(db.release).toHaveBeenCalledOnce()});
 it('rejects ordinary user and future bot identities',async()=>{for(const kind of ['user','bot_service']){const s=fixture();await expect(s.review({kind,id:'3'},'1',true)).rejects.toMatchObject({code:403});expect(s.state.count).toBe(0)}});
});
