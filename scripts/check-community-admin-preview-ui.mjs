// Focused, isolated UI verification: real public DetailCard inside admin previews.
import assert from 'node:assert/strict';
import {writeFile,unlink} from 'node:fs/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {chromium} from 'playwright';
import {requirePaths,checkHttp,checkPageReady,launchBrowser} from './testing/preflight.mjs';
const root=fileURLToPath(new URL('../',import.meta.url)),front=root+'.local/community/source/vue3-project';
const start=performance.now(),timings={};
await requirePaths([{path:front+'/node_modules/vite/dist/node/index.js',label:'社区前端依赖',next:'按 TESTING.md 准备社区源码和前端依赖。'}]);
const {createServer}=await import(pathToFileURL(front+'/node_modules/vite/dist/node/index.js'));
const html=front+'/niuren-preview-test.html',entry=front+'/niuren-preview-test.js';
const image='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aL1sAAAAASUVORK5CYII=';
let server,browser;
try {
 await writeFile(html,'<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><div id="app"></div><script type="module" src="/niuren-preview-test.js"></script>');
 await writeFile(entry,`import {createApp,ref,h} from 'vue';import {createPinia} from 'pinia';import {createRouter,createWebHistory} from 'vue-router';import {lazyPlugin} from './src/directives';import Preview from './src/views/admin/components/PostPreviewDrawer.vue';import './src/assets/css/index.css';import './src/views/admin/admin-ui.css';
 const app=createApp({setup(){const visible=ref(false),id=ref(1);return()=>h('main',[...[1,2,3].map(n=>h('button',{onClick:()=>{id.value=n;visible.value=true}},'预览'+n)),h(Preview,{visible:visible.value,postId:id.value,'onUpdate:visible':v=>visible.value=v})])}});
 app.use(createPinia());app.use(createRouter({history:createWebHistory(),routes:[{path:'/:pathMatch(.*)*',component:{render:()=>null}}]}));app.use(lazyPlugin);app.mount('#app');`);
 timings.preflight=performance.now()-start;
 server=await createServer({root:front,server:{host:'127.0.0.1',port:0},logLevel:'error'});await server.listen();
 const base='http://127.0.0.1:'+server.httpServer.address().port;
 await checkHttp({baseURL:base,path:'/niuren-preview-test.html',validate:body=>body.includes('niuren-preview-test.js'),readyTimeoutMs:5000});
 timings.service=performance.now()-start-timings.preflight;
 browser=await launchBrowser(chromium);
 const page=await browser.newPage({viewport:{width:1440,height:960}}),errors=[],calls=[];
 page.setDefaultTimeout(10000);page.on('pageerror',error=>errors.push(error.message));
 await page.route(url=>url.pathname.startsWith('/api/'),async route=>{
   const req=route.request(),pathname=new URL(req.url()).pathname;calls.push({pathname,method:req.method()});
   let data={};
   if(pathname.startsWith('/api/admin/posts/')) {
     const id=Number(pathname.split('/').at(-1));data={id,title:'后台预览'+id,nickname:'测试作者',content:id===2?'https://www.bilibili.com/video/BV1B7411m7LV/':'第一行<br>第二行',images:id===1?[image,image]:[],type:id===3?2:1,video_url:id===3?'/preview-test.mp4':null,status:2,tags:['测试标签'],view_count:5,like_count:3};
   } else if(pathname==='/api/bilibili/video')data={bvid:'BV1B7411m7LV',url:'https://www.bilibili.com/video/BV1B7411m7LV/',title:'预览视频卡片',author:'测试 UP 主',cover:image};
   await route.fulfill({json:{code:200,data}});
 });
 await page.goto(base+'/niuren-preview-test.html');
 for(const viewport of [{width:1440,height:960},{width:390,height:844}]) {
   await page.setViewportSize(viewport);
   await page.getByRole('button',{name:'预览1',exact:true}).click();
   await checkPageReady(page,{readySelector:'.admin-post-preview .post-title'});
   await page.locator('.post-title').filter({hasText:'后台预览1'}).waitFor();
   await page.locator('.post-tags').getByText('#测试标签',{exact:true}).waitFor();
   await page.locator('.post-text').getByText('第一行',{exact:false}).waitFor();
   assert.equal(await page.locator('.input-container').count(),0);
   if(viewport.width>768) {
     await page.locator('.image-section').hover();await page.locator('.image-section .next-btn').click();
     await page.waitForFunction(()=>document.querySelector('.image-slider')?.style.transform.includes('100%'));
   } else {assert(await page.locator('.mobile-image-container').isVisible());assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));}
   await page.getByRole('button',{name:'关闭预览',exact:true}).click();await page.locator('.admin-post-preview').waitFor({state:'detached'});
   await page.getByRole('button',{name:'预览2',exact:true}).click();await page.locator('.bilibili-card').getByText('预览视频卡片').waitFor();
   assert.equal(await page.locator('.image-section').isVisible(),false);
   await page.getByRole('button',{name:'关闭预览',exact:true}).click();await page.locator('.admin-post-preview').waitFor({state:'detached'});
   await page.getByRole('button',{name:'预览3',exact:true}).click();await page.locator('.post-title').filter({hasText:'后台预览3'}).waitFor();
   assert.equal(await page.locator('video').first().getAttribute('src'),'/preview-test.mp4');
   await page.getByRole('button',{name:'关闭预览',exact:true}).click();await page.locator('.admin-post-preview').waitFor({state:'detached'});
 }
 assert.deepEqual(errors,[]);
 assert(calls.every(call=>call.method==='GET'&&(call.pathname.startsWith('/api/admin/posts/')||call.pathname==='/api/bilibili/video')),'Preview requested public post/comment data or a write endpoint');
 timings.page=performance.now()-start-timings.preflight-timings.service;
 console.log(JSON.stringify({kind:'targeted',desktop:true,mobile:true,carousel:true,bilibili:true,videoSource:true,noPublicRequests:true,noWrites:true,screenshots:0,failures:0,retries:0,timings}));
} finally {
 const cleanup=performance.now();await browser?.close();await server?.close();await Promise.all([html,entry].map(file=>unlink(file).catch(()=>{})));
 console.log(JSON.stringify({cleanupMs:performance.now()-cleanup,totalMs:performance.now()-start}));
}
