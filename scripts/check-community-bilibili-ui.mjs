import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {chromium} from 'playwright';
import {checkHttp,checkPageReady,requirePaths,launchBrowser,classifyFailure} from './testing/preflight.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));
const front=root+'.local/community/source/vue3-project';
await requirePaths([
 {path:front+'/src/utils/niuren-bilibili.js',label:'社区生成源码',next:'执行 npm run community:prepare，再按 TESTING.md 安装生成前端的锁定依赖。'},
 {path:front+'/node_modules/vite/dist/node/index.js',label:'社区 Vite 依赖',next:'在生成的 vue3-project 中执行 npm ci --no-audit --no-fund。'},
]);
const {createServer}=await import(pathToFileURL(front+'/node_modules/vite/dist/node/index.js'));
process.chdir(front);
let browser,server,page;
const errors=[];
const bvid='BV1B7411m7LV',url=`https://www.bilibili.com/video/${bvid}/`;
const user={id:7,user_id:'preview',nickname:'预览用户',avatar:'',verified:0};
const pagination={page:1,limit:20,total:0,pages:1};
const post={id:7,title:'B 站视频分享',content:`推荐观看：\n${url}?p=2&share_source=copy\n看完再来聊聊。`,user_id:7,author_auto_id:7,author_account:'preview',nickname:'预览用户',type:1,status:0,images:[],tags:[],created_at:'2026-10-31T10:00:00Z'};
const manyBvids=Array.from({length:18},(_,index)=>`BV1B7411m7L${index.toString(36).toUpperCase()}`);
const manyPost={...post,id:9,title:'B 站视频汇总',content:manyBvids.map((id,index)=>`第 ${index+1} 条 https://www.bilibili.com/video/${id}/`).join('\n')};
const out=root+'artifacts/community-bilibili';
let submitted, savedDraft, failMetadata=false;
try {
 await mkdir(out,{recursive:true});
 server=await createServer({root:front,server:{host:'127.0.0.1',port:0},logLevel:'error'});
 await server.listen();
 const base='http://127.0.0.1:'+server.httpServer.address().port;
 await checkHttp({baseURL:base,path:'/post?id=7',validate:html=>html.includes('/src/main.js'),readyTimeoutMs:5000});
 browser=await launchBrowser(chromium);
 page=await browser.newPage({viewport:{width:1440,height:960}});
 page.setDefaultTimeout(15000);
 page.on('pageerror',e=>errors.push(e.message));
 await page.addInitScript(user=>{localStorage.setItem('token','preview');localStorage.setItem('userInfo',JSON.stringify(user));},user);
 await page.route(url=>url.pathname.startsWith('/api/'),async route=>{
   const request=route.request(),p=new URL(request.url()).pathname;
   let data={};
   if(p==='/api/bilibili/video') {
     if(failMetadata) return route.fulfill({status:502,json:{code:502}});
     data={bvid,url:new URL(request.url()).searchParams.get('input'),title:'一起看看这段视频',author:'牛棚 UP 主',cover:base+'/favicon-64x64.png'};
   }
   else if(p==='/api/auth/me')data=user;
   else if(p==='/api/niuren/profile-setup')data={needsSetup:false};
   else if(p==='/api/niuren/civility')data={needsAck:false};
   else if(p==='/api/categories')data=[{id:1,name:'日常',category_title:'daily'}];
   else if(p==='/api/posts/7')data=post;
   else if(p==='/api/posts' && request.method()==='POST'){submitted=request.postDataJSON();if(submitted.status===1)savedDraft={...post,...submitted,id:8,category:'日常'};data={id:8,status:submitted.status};}
   else if(p==='/api/posts/8' && request.method()==='PUT'){submitted=request.postDataJSON();data={id:8,status:submitted.status};}
   else if(p==='/api/posts/8')data=savedDraft;
   else if(p==='/api/posts/9')data=manyPost;
   else if(p.endsWith('/comments'))data={comments:[],pagination};
   else if(p.includes('/posts'))data={posts:[],pagination};
   else if(p.includes('tags')||p.includes('suggest'))data=[];
   else if(p.includes('unread'))data={total:0,count:0};
   await route.fulfill({json:{code:200,message:'preview',data}});
 });
 const response=await page.goto(base+'/post?id=7',{waitUntil:'domcontentloaded'});
 assert.equal(response.status(),200,'Community page HTTP status');
 await checkPageReady(page,{readySelector:'.bilibili-card',authenticated:true});
 // Fetch in the page so Playwright route fixtures (and this browser identity)
 // are exercised, unlike context.request which bypasses those route handlers.
 const identity=await page.evaluate(async()=>{
   const response=await fetch('/api/auth/me');
   if(!response.ok || !response.headers.get('content-type')?.includes('application/json'))return false;
   const payload=await response.json();return payload.code===200 && payload.data?.id===7;
 });
 assert.equal(identity,true,'Community test identity fixture is not active');
 const card=page.locator('.bilibili-card');
 await card.getByText('一起看看这段视频').waitFor();
 assert.equal(await page.locator('.image-section').isVisible(),false);
 assert.equal(await card.getAttribute('href'),url+'?p=2');
 assert.equal(await card.getAttribute('target'),'_blank');
 assert.equal(await card.getAttribute('rel'),'noopener noreferrer');
 assert.equal(await page.locator('iframe').count(),0);
 assert(!(await page.locator('.post-content').innerText()).includes('share_source'));
 await page.screenshot({path:out+'/desktop.png',fullPage:true});
 await page.setViewportSize({width:390,height:844});
 await page.reload();
 await card.getByText('一起看看这段视频').waitFor();
 const mobileBounds=await card.boundingBox();
 assert(mobileBounds.x>=0 && mobileBounds.x+mobileBounds.width<=390);
 assert.equal(await page.locator('.mobile-image-container').isVisible(),false);
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 await page.screenshot({path:out+'/mobile.png',fullPage:true});
 failMetadata=true; await page.reload();
 await card.getByText('B 站视频',{exact:true}).waitFor();
 assert.equal(await card.getAttribute('href'),url+'?p=2');
 await page.setViewportSize({width:1440,height:960});
 failMetadata=false;
 await page.goto(base+'/publish');
 await page.getByPlaceholder('请输入标题').fill('分享 B 站视频');
 await page.locator('.content-textarea').fill('看完欢迎来聊聊。');
 await page.getByRole('button',{name:'＋ 添加 B 站视频'}).click();
 await page.locator('#bilibili-video-input').fill('https://evil.test/video/'+bvid);
 await page.getByRole('button',{name:'添加到正文'}).click();
 await page.getByRole('alert').filter({hasText:'请填写有效'}).waitFor();
 await page.locator('#bilibili-video-input').fill(bvid);
 await page.getByRole('button',{name:'添加到正文'}).click();
 const editor=page.locator('.content-textarea');
 const embed=editor.locator('[data-bilibili-url]');
 await embed.waitFor();
 assert.equal(await embed.getAttribute('data-bilibili-url'),url);
 assert(!(await editor.innerText()).includes('https://'));
 await embed.getByText('一起看看这段视频').waitFor();
 await embed.getByRole('button',{name:'替换链接'}).click();
 await page.locator('#bilibili-replacement').fill('https://evil.test/video/'+bvid);
 await page.getByRole('button',{name:'保存链接'}).click();
 await page.getByRole('alert').filter({hasText:'请填写有效'}).waitFor();
 assert.equal(await embed.getAttribute('data-bilibili-url'),url);
 const replacement=url+'?p=3';
 await page.locator('#bilibili-replacement').fill(replacement);
 await page.getByRole('button',{name:'保存链接'}).click();
 assert.equal(await embed.getAttribute('data-bilibili-url'),replacement);
 await editor.focus(); await page.keyboard.press('Control+z');
 assert.equal(await embed.getAttribute('data-bilibili-url'),url);
 await page.keyboard.press('Control+Shift+z');
 assert.equal(await embed.getAttribute('data-bilibili-url'),replacement);
 await embed.getByRole('button',{name:'删除视频'}).click();
 assert.equal(await embed.count(),0);
 await editor.focus(); await page.keyboard.press('Control+z');
 assert.equal(await embed.getAttribute('data-bilibili-url'),replacement);
 const copied=await editor.evaluate(root=>{
   const range=document.createRange();range.selectNodeContents(root);
   const selection=window.getSelection();selection.removeAllRanges();selection.addRange(range);
   const clipboardData=new DataTransfer();root.dispatchEvent(new ClipboardEvent('copy',{bubbles:true,cancelable:true,clipboardData}));
   return clipboardData.getData('text/plain');
 });
 assert(copied.includes(replacement)); assert(copied.includes('看完欢迎来聊聊。'));
 assert(!copied.includes('替换链接')); assert(!copied.includes('一起看看'));
 await editor.evaluate((root,url)=>{
   const range=document.createRange();range.selectNodeContents(root);range.collapse(false);
   const selection=window.getSelection();selection.removeAllRanges();selection.addRange(range);
   const clipboardData=new DataTransfer();clipboardData.setData('text/plain','\n'+url+'?p=2');
   root.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData}));
 },url);
 assert.equal(await embed.count(),2);
 await page.keyboard.press('Control+z'); assert.equal(await embed.count(),1);
 await page.keyboard.press('Control+Shift+z'); assert.equal(await embed.count(),2);
 await embed.nth(1).getByRole('button',{name:'删除视频'}).click();
 assert.equal(await embed.count(),1);
 assert((await editor.innerText()).includes('看完欢迎来聊聊。'));
 await page.locator('.category-section .dropdown-toggle').click();
 await page.locator('.category-section .dropdown-option').first().click();
 await page.screenshot({path:out+'/publish.png',fullPage:true});
 assert(await page.locator('.publish-btn').isEnabled());
 await Promise.all([page.waitForRequest(r=>new URL(r.url()).pathname==='/api/posts'&&r.method()==='POST'),page.locator('.draft-btn').click()]);
 assert.equal(submitted.status,1); assert(submitted.content.includes(replacement)); assert(!submitted.content.includes('data-bilibili')); assert(!submitted.content.includes('替换链接'));
 await page.waitForURL('**/draft-box');
 await page.setViewportSize({width:390,height:844});
 await page.goto(base+'/publish?draftId=8&mode=edit');
 await embed.getByText('一起看看这段视频').waitFor();
 assert.equal(await embed.getAttribute('data-bilibili-url'),replacement);
 assert(!(await editor.innerText()).includes('https://'));
 const editorBounds=await editor.boundingBox(),embedBounds=await embed.boundingBox();
 assert(editorBounds.width>300 && editorBounds.x>=0 && editorBounds.x+editorBounds.width<=390);
 assert(embedBounds.width>250 && embedBounds.x>=0 && embedBounds.x+embedBounds.width<=390);
 await page.screenshot({path:out+'/editor-mobile.png',fullPage:true});
 await page.setViewportSize({width:1440,height:960});
 await page.reload();
 await embed.getByText('一起看看这段视频').waitFor();
 // Re-select the fixture category; upstream draft hydration may not preserve its numeric id.
 await page.locator('.category-section .dropdown-toggle').click();
 await page.locator('.category-section .dropdown-option').first().click();
 await Promise.all([page.waitForRequest(r=>new URL(r.url()).pathname==='/api/posts/8'&&r.method()==='PUT'),page.locator('.publish-btn').click()]);
 assert(submitted.content.includes(replacement)); assert.equal(submitted.status,2); assert.deepEqual(submitted.images,[]);
 assert(!submitted.content.includes('替换链接')); assert(!submitted.content.includes('一起看看'));
 // Exercise text-node matching and an 18-video roundup: tags, mention anchors and deceptive domains must survive untouched.
 const summary=await page.evaluate(async bvids=>{
   const {videoSegments}=await import('/src/utils/niuren-bilibili.js');
   const content=bvids.map((id,index)=>`第 ${index+1} 条 https://www.bilibili.com/video/${id}/`).join('\n')
     +'。<a class="mention-link" href="/user/7">@牛崽</a> https://bilibili.com.evil.test/video/'+bvids[0]+'/';
   const segments=videoSegments(content);
   return {urls:segments.filter(s=>s.url).map(s=>s.url),html:segments.filter(s=>s.html).map(s=>s.html).join('')};
 },manyBvids);
 assert.equal(summary.urls.length,18);
 assert.equal(new Set(summary.urls).size,18);
 assert(summary.html.includes('mention-link'));
 assert(summary.html.includes('bilibili.com.evil.test'));
 await page.goto(base+'/post?id=9',{waitUntil:'domcontentloaded'});
 const summaryCards=page.locator('.bilibili-card');
 await summaryCards.nth(17).waitFor();
 assert.equal(await summaryCards.count(),18);
 assert.deepEqual(errors,[]);
 console.log(JSON.stringify({desktop:true,mobile:true,metadataFallback:true,editorCards:true,replaceDeleteUndo:true,copyPaste:true,draftRoundTrip:true,submitWithoutImage:true,summaryCards:true,pageErrors:errors}));
} catch(error) {
 console.error(classifyFailure(error).message);
 console.error(JSON.stringify({pageErrors:errors,body:await page?.locator('body').innerText()}));
 await page?.screenshot({path:out+'/failure.png',fullPage:true});
 throw error;
} finally {await browser?.close();await server?.close();}
