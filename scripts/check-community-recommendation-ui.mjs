import assert from 'node:assert/strict';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import { chromium } from 'playwright';
import { expect } from '@playwright/test';
import { checkHttp, requirePaths, launchBrowser, classifyFailure } from './testing/preflight.mjs';
const started=Date.now(), timings={};
const require=createRequire(import.meta.url);
const {createFeed}=require('../deploy/community/recommendation.cjs');
const front=fileURLToPath(new URL('../.local/community/source/vue3-project',import.meta.url));
let report;
let browser,server,phase='Preflight';
try {
  await requirePaths([{path:front+'/src/utils/niuren-recommendation.js',label:'推荐生成源码',next:'运行 npm run community:prepare。'},{path:front+'/node_modules/vite/dist/node/index.js',label:'社区前端依赖',next:'按 TESTING.md 安装社区前端依赖。'}]);
  timings.preflightMs=Date.now()-started;
  phase='服务启动'; const serviceAt=Date.now();
  const {createServer}=await import(pathToFileURL(front+'/node_modules/vite/dist/node/index.js'));
  server=await createServer({root:front,server:{host:'127.0.0.1',port:0},logLevel:'error'});
  await server.listen();
  const base='http://127.0.0.1:'+server.httpServer.address().port;
  await checkHttp({baseURL:base,path:'/explore',validate:html=>html.includes('/src/main.js'),readyTimeoutMs:5000});
  timings.serviceMs=Date.now()-serviceAt;
  phase='浏览器启动'; browser=await launchBrowser(chromium);
  const page=await browser.newPage({viewport:{width:390,height:844}});page.setDefaultTimeout(10000);
  const user={id:7,user_id:'feed-preview',nickname:'测试用户',avatar:'',verified:0};
  await page.addInitScript(user=>{localStorage.setItem('token','feed-preview');localStorage.setItem('userInfo',JSON.stringify(user));},user);
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  const posts=Array.from({length:25},(_,i)=>({id:i+1,user_id:i%4+1,nickname:'作者'+(i%4),title:'推荐测试帖子 '+(i+1),content:'测试正文',type:1,status:0,images:[base+'/feed-fixture.svg'],user_avatar:base+'/feed-fixture.svg',tags:[],created_at:new Date(Date.now()-i*3600000).toISOString(),view_count:i,like_count:0,collect_count:0,comment_count:0}));
  const feed=createFeed();const requests=[];
  let failPage=false,expirePage=false;
  await page.route('**/feed-fixture.svg*',route=>route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="480" height="640"><rect width="480" height="640" fill="#dce4d5"/></svg>'}));
  await page.route(url=>url.pathname.startsWith('/api/'),async route=>{
    const url=new URL(route.request().url()),p=url.pathname;let data={};
    if(p==='/api/posts' && url.searchParams.get('category')==='recommend') {
      const query=Object.fromEntries(url.searchParams);requests.push(query);
      if(Number(query.page)>1 && (failPage || expirePage)) {
        const status=expirePage?409:503;failPage=false;expirePage=false;
        return route.fulfill({status,json:{code:status,message:'测试故障'}});
      }
      const result=await feed.page({execute:async()=>[posts]},query);
      data={posts:result.ids.map(id=>posts.find(p=>String(p.id)===id)),pagination:{page:result.page,limit:result.limit,total:result.total,pages:Math.ceil(result.total/result.limit),feed:result.token}};
    }
    else if(p==='/api/auth/me')data=user;
    else if(p==='/api/niuren/profile-setup')data={needsSetup:false};
    else if(p==='/api/niuren/civility')data={needsAck:false};
    else if(p==='/api/categories')data=[{id:1,name:'日常',category_title:'daily'}];
    else if(/^\/api\/posts\/\d+$/.test(p))data=posts.find(post=>post.id===Number(p.split('/').at(-1)));
    else if(p.endsWith('/comments'))data={comments:[],pagination:{page:1,pages:0,total:0}};
    else if(p.includes('/posts'))data={posts:[],pagination:{page:1,pages:0,total:0}};
    else if(p.includes('tags')||p.includes('suggest'))data=[];
    else if(p.includes('unread'))data={total:0,count:0};
    await route.fulfill({json:{code:200,message:'test fixture',data}});
  });
  phase='页面验证';const verifyAt=Date.now();
  const response=await page.goto(base+'/explore',{waitUntil:'domcontentloaded'});assert.equal(response.status(),200);
  await expect(page.locator('.waterfall-item')).toHaveCount(12);
  await expect(page.locator('.item-content').first()).not.toHaveClass(/content-hidden/);
  assert.equal(requests[0].limit,'12');assert.equal(requests[0].feed,undefined);
  await expect.poll(()=>page.evaluate(()=>Object.keys(JSON.parse(localStorage.getItem('niuren-feed-history-v1')||'{}').shown||{}).length)).toBeGreaterThan(0);
  async function bottom(){await page.evaluate(()=>{window.scrollTo(0,document.documentElement.scrollHeight);window.dispatchEvent(new Event('scroll'));});}
  await bottom();await expect(page.locator('.waterfall-item')).toHaveCount(24);
  await page.getByRole('button',{name:'继续浏览',exact:true}).click();await expect(page.locator('.waterfall-item')).toHaveCount(25);
  await expect(page.getByText('你已看完当前内容')).toBeVisible();
  const ids=await page.locator('.waterfall-item').evaluateAll(elements=>elements.map(el=>el.dataset.itemId));
  assert.equal(new Set(ids).size,25);assert.equal(requests[1].feed,requests[2].feed);
  await page.getByRole('button',{name:'重逛往期'}).click();
  await expect(page.locator('.waterfall-item')).toHaveCount(12);
  assert.equal(requests.at(-1).feed,undefined);assert(requests.at(-1).shown);
  // Actual detail reading records a stronger history signal.
  await page.evaluate(()=>window.scrollTo(0,0));
  const firstCard=page.locator('.waterfall-item').first();
  const firstId=await firstCard.getAttribute('data-item-id');
  await firstCard.locator('.content-img').click();
  await expect.poll(()=>page.evaluate(id=>!!JSON.parse(localStorage.getItem('niuren-feed-history-v1')||'{}').read?.[id],firstId)).toBe(true);
  await page.goBack();
  failPage=true;await bottom();
  await expect(page.getByRole('alert')).toContainText('加载失败');
  await page.getByRole('button',{name:'重试',exact:true}).click();
  await expect(page.locator('.waterfall-item')).toHaveCount(24);
  expirePage=true;await bottom();
  await expect(page.getByRole('alert')).toContainText('本轮推荐已过期');
  await page.getByRole('button',{name:'刷新换一批',exact:true}).click();
  await expect(page.locator('.waterfall-item')).toHaveCount(12);
  assert(requests.at(-1).read.split(',').includes(firstId));
  await page.setViewportSize({width:1440,height:960});
  await expect(page.locator('.waterfall-item')).toHaveCount(12);
  assert.deepEqual(errors,[]);
  timings.verificationMs=Date.now()-verifyAt;
  report={scope:'targeted recommendation UI',viewports:[390,1440],...timings,screenshots:0,retries:0};
} catch(error) {
  console.error(JSON.stringify({phase,wallMs:Date.now()-started,error:classifyFailure(error).code,detail:error.message}));process.exitCode=1;
} finally {
  const cleanupAt=Date.now();await browser?.close();await server?.close();
  if(report)console.log(JSON.stringify({...report,cleanupMs:Date.now()-cleanupAt,wallMs:Date.now()-started}));
}
