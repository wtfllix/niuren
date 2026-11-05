// Isolated contract check against generated routes. No database, credentials or HTTP listener.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import vm from 'node:vm';
const started=Date.now();
const require=createRequire(import.meta.url);
const {createFeed}=require('../deploy/community/recommendation.cjs');
const handlers={};
const router=new Proxy({}, {get:(_,method)=>(url,...args)=>{handlers[method+url]=args.at(-1);}});
let items=Array.from({length:73},(_,i)=>({id:i+1,user_id:i%4,created_at:new Date(),status:0,view_count:i}));
let sqlCalls=[];
const pool={execute:async(sql,params)=>{
  sqlCalls.push({sql,params});
  if(sql.startsWith('SELECT id,'))return [items.filter(p=>p.status===0)];
  if(sql.includes('COUNT(*)'))return [[{total:items.filter(p=>p.status===0).length}]];
  assert(sql.includes('WHERE p.status = ?'));
  assert.equal(params[0],'0');
  if(sql.includes('FIELD')){
    const ids=params.slice(1,1+(params.length-1)/2);
    return [ids.map(id=>items.find(p=>String(p.id)===id && p.status===0)).filter(Boolean).map(p=>({...p}))];
  }
  return [[]];
},query:async()=>[[]]};
const code=await readFile(new URL('../.local/community/source/express-project/routes/posts.js',import.meta.url),'utf8');
vm.runInNewContext(code,{module:{exports:{}},console,require:name=>{
  if(name.includes('recommendation'))return {createFeed};
  if(name.includes('publication'))return {handler:()=>()=>{}};
  if(name==='express')return {Router:()=>router};
  if(name.includes('config/config'))return {pool};
  if(name.includes('constants'))return {HTTP_STATUS:{UNAUTHORIZED:401},RESPONSE_CODES:{SUCCESS:200}};
  return {};
}});
async function request(query){
  let status=200,payload;
  const res={status(value){status=value;return this;},json(value){payload=value;return this;}};
  await handlers['get/']({query},res);
  return {status,payload};
}
const first=await request({category:'recommend',limit:12});
assert.equal(first.status,200);
assert.equal(first.payload.data.posts.length,12);
assert.equal(first.payload.data.pagination.total,73);
const feed=first.payload.data.pagination.feed;
// Ranking changes and newly published posts must not alter this browsing session.
items.push({id:99,user_id:9,status:0,created_at:new Date(),view_count:99999});
const ids=first.payload.data.posts.map(p=>p.id);
for(let page=2;page<=7;page++){
  const result=await request({category:'recommend',limit:12,page,feed});
  ids.push(...result.payload.data.posts.map(p=>p.id));
}
assert.equal(ids.length,73);assert.equal(new Set(ids).size,73);assert(!ids.includes(99));
// A withdrawn post is rechecked even though its ID survives in a snapshot.
const withdrawn=ids[12];items.find(p=>p.id===withdrawn).status=2;
const second=await request({category:'recommend',limit:12,page:2,feed});
assert(!second.payload.data.posts.some(p=>p.id===withdrawn));
assert.equal(second.payload.data.posts.length,11);
assert.equal((await request({category:'recommend',limit:12,feed:'expired'})).status,409);
assert.equal((await request({category:'recommend',status:1})).status,401);
sqlCalls=[];
const category=await request({category:'1',limit:20});
assert.equal(category.payload.data.pagination.feed,undefined);
assert(sqlCalls.some(({sql})=>sql.includes('ORDER BY p.created_at DESC')));
console.log(JSON.stringify({scope:'generated route contract',checks:7,wallMs:Date.now()-started,retries:0}));
// Execute the actual generated setup script with Vue reactivity, without mounting a DOM.
// This checks pagination/retry races even in environments that prohibit browser listeners.
const frontRequire=createRequire(new URL('../.local/community/source/vue3-project/package.json',import.meta.url));
const {ref,computed}=frontRequire('vue');
const vue=await readFile(new URL('../.local/community/source/vue3-project/src/components/WaterfallFlow.vue',import.meta.url),'utf8');
const setup=vue.split('<script setup>')[1].split('</script>')[0].replace(/^import .*$/gm,'');
let respond, calls=[];
const fixturePosts=Array.from({length:25},(_,i)=>({id:i+1,title:'帖子'+(i+1)}));
function normal(params){
  return Promise.resolve({posts:fixturePosts.slice((params.page-1)*params.limit,params.page*params.limit),pagination:{feed:'fixture-snapshot'},hasMore:params.page<3});
}
respond=normal;
const state={};
const sandbox={
  ref,computed,watch:()=>{},onMounted:()=>{},onUnmounted:()=>{},
  nextTick:callback=>callback?.(),requestAnimationFrame:callback=>callback(),setTimeout:()=>0,
  defineProps:schema=>Object.fromEntries(Object.entries(schema).map(([key,value])=>[key,typeof value.default==='function'?value.default():value.default])),
  defineEmits:()=>()=>{},useRouter:()=>({}),useUserStore:()=>({}),useAuthStore:()=>({}),
  useLikeStore:()=>({initPostsLikeStates:()=>{}}),useCollectStore:()=>({initPostsCollectStates:()=>{}}),
  getPostList:params=>{calls.push(params);return respond(params);},feedHistory:()=>({shown:'1,2',read:'3'}),
  window:{innerWidth:390},console:{error:()=>{}},state
};
vm.runInNewContext(setup+'\nprops.category="recommend";Object.assign(state,{initContent,loadMoreContent,retryFeed,contentList,currentPage,hasMore,feedError,feedExpired});',sandbox);
await state.initContent();assert.equal(state.contentList.value.length,12);assert.equal(calls[0].shown,'1,2');
await state.loadMoreContent();assert.equal(state.contentList.value.length,24);assert.equal(calls.at(-1).feed,'fixture-snapshot');
await state.loadMoreContent();assert.equal(state.contentList.value.length,25);assert.equal(state.hasMore.value,false);
// Failed page remains retryable and is not reported as exhaustion.
await state.initContent();respond=async()=>{throw new Error('offline');};
await state.loadMoreContent();assert.equal(state.currentPage.value,1);assert.equal(state.hasMore.value,true);assert(state.feedError.value);
respond=normal;await state.retryFeed();assert.equal(state.contentList.value.length,24);assert.equal(state.feedError.value,'');
respond=async()=>{throw {response:{status:409}};};await state.loadMoreContent();assert.equal(state.feedExpired.value,true);
respond=normal;await state.retryFeed();assert.equal(state.contentList.value.length,12);assert.equal(state.feedExpired.value,false);
// An old page request completing after refresh must not append into the new session.
let resolveOld;respond=()=>new Promise(resolve=>{resolveOld=resolve;});const old=state.loadMoreContent();
respond=normal;await state.initContent();
resolveOld({posts:[{id:999,title:'stale'}],hasMore:false});await old;
assert.equal(state.contentList.value.length,12);assert(!state.contentList.value.some(p=>p.id===999));assert.equal(state.hasMore.value,true);
// Old first-page results must not replace a newer refresh either.
let resolveInitial;respond=()=>new Promise(resolve=>{resolveInitial=resolve;});const initial=state.initContent();
respond=normal;await state.initContent();resolveInitial({posts:[{id:998,title:'stale'}],hasMore:false});await initial;
assert.equal(state.contentList.value.length,12);assert(!state.contentList.value.some(p=>p.id===998));

// Refresh failure preserves old cards, but retry must restart page one.
respond=async()=>{throw new Error('offline');};await state.initContent();
respond=normal;await state.retryFeed();assert.equal(calls.at(-1).page,1);assert.equal(calls.at(-1).feed,undefined);assert.equal(state.contentList.value.length,12);
console.log(JSON.stringify({scope:'generated Vue feed state contract',checks:8,wallMs:Date.now()-started,retries:0}));
// Verify the generated API wrapper carries snapshot/history and never turns an outage into exhaustion.
const apiSource=(await readFile(new URL('../.local/community/source/vue3-project/src/api/posts.js',import.meta.url),'utf8'))
  .replace(/^import .*$/gm,'').replace(/export async function/g,'async function').replace(/import\.meta\.url/g,"'http://fixture.test/src/api/posts.js'");
let apiResponse={success:true,data:{posts:[{id:1,title:'帖子',images:[]}],pagination:{page:1,pages:3,feed:'api-snapshot'}}},forwarded,readId;
const api={};
vm.runInNewContext(apiSource+'\nObject.assign(api,{getPostList,getPostDetail});',{
  api,URL,console:{error:()=>{}},getDefaultAvatar:()=>'',
  postApi:{getPosts:async params=>{forwarded=params;return apiResponse;},getPostDetail:async()=>({data:{id:1,images:[]}})},
  hasViewedPost:()=>false,markPostAsViewed:()=>{},rememberFeed:id=>{readId=id;}
});
const result=await api.getPostList({category:'recommend',feed:'api-snapshot',read:'1',shown:'2',page:2,limit:12});
assert.equal(result.hasMore,true);assert.equal(result.pagination.feed,'api-snapshot');assert.equal(forwarded.feed,'api-snapshot');assert.equal(forwarded.read,'1');
apiResponse={success:false,data:null};await assert.rejects(api.getPostList({category:'recommend'}));
await api.getPostDetail(1);assert.equal(readId,1);
console.log(JSON.stringify({scope:'generated API wrapper contract',checks:3,wallMs:Date.now()-started,retries:0}));
