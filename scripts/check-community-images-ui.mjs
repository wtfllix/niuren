// Targeted Chromium check of the real production build, served by route fixtures (no listener).
import assert from 'node:assert/strict';
import {readFile,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
import {chromium} from 'playwright';
import {expect} from '@playwright/test';
import sharp from 'sharp';
import {requirePaths,launchBrowser,classifyFailure} from './testing/preflight.mjs';
const root=fileURLToPath(new URL('../',import.meta.url)),dist=path.join(root,'.local/community/source/vue3-project/dist');
const require=createRequire(import.meta.url),{createMediaStore}=require('../deploy/community/media.cjs');
const started=Date.now(),timings={};let browser,directory,report,phase='Preflight';
try {
  await requirePaths([{path:path.join(dist,'index.html'),label:'社区生产构建',next:'先按 TESTING.md 准备社区源码和依赖，再构建社区前端。'}]);
  timings.preflightMs=Date.now()-started;directory=await mkdtemp(path.join(tmpdir(),'community-images-ui-'));
  const rows=new Map();
  const media=createMediaStore({directory,env:{COMMUNITY_MEDIA_RESERVE_BYTES:'0'},pool:{execute:async(sql,args)=>{
    if(sql.startsWith('SELECT'))return [[rows.get(args[0])].filter(Boolean)];
    if(sql.startsWith('INSERT'))rows.set(args[0],{media_key:args[0],byte_size:args[1],sha256:args[2],content_type:args[3],storage_provider:'local'});
    return [{affectedRows:1}];
  }}});
  phase='浏览器启动';browser=await launchBrowser(chromium);
  const page=await browser.newPage({viewport:{width:390,height:844}});page.setDefaultTimeout(10000);
  const user={id:7,user_id:'preview',nickname:'测试用户',avatar:'',verified:0};
  await page.addInitScript(user=>{localStorage.setItem('token','fixture');localStorage.setItem('userInfo',JSON.stringify(user));},user);
  let complete=false,postImage,submitted;const uploads=[],fileRequests=[],errors=[];page.on('pageerror',error=>errors.push(error.message));
  const post=()=>({id:8,user_id:7,nickname:user.nickname,title:'图片测试',content:'正文',type:1,status:0,images:postImage?[postImage]:[],tags:[],created_at:new Date().toISOString()});
  const pagination={page:1,pages:1,total:1,limit:12,feed:'fixture'};
  await page.route('https://community.test/**',async route=>{
    const request=route.request(),url=new URL(request.url()),pathname=url.pathname;
    if(pathname.startsWith('/api/files/')){
      fileRequests.push(pathname+url.search);let status=200;
      const res={headersSent:false,status(value){status=value;return this;},set(){return this;},end:()=>route.fulfill({status,body:''}),sendFile:async(file,options)=>route.fulfill({status,contentType:options.headers['Content-Type'],body:await readFile(file)})};
      return media.serve({params:{kind:'images',filename:pathname.split('/').at(-1)},query:Object.fromEntries(url.searchParams),method:request.method()},res);
    }
    if(pathname.startsWith('/api/')){
      let data={};
      if(pathname==='/api/auth/me')data=user;
      else if(pathname==='/api/niuren/profile-setup'){if(request.method()==='POST')complete=true;data={needsSetup:!complete};}
      else if(pathname==='/api/niuren/civility')data={needsAck:false};
      else if(pathname==='/api/categories')data=[{id:1,name:'日常',category_title:'daily'}];
      else if(pathname==='/api/upload/single'){
        const form=await new Request(request.url(),{method:'POST',headers:request.headers(),body:request.postDataBuffer()}).formData();
        const file=form.get('file'),purpose=form.get('purpose')||'post';
        const result=await media.upload(Buffer.from(await file.arrayBuffer()),file.name,file.type,undefined,purpose);
        uploads.push({purpose,result});if(!result.success)return route.fulfill({status:400,json:{code:400,message:result.message}});
        data=result;if(purpose==='post')postImage=result.url;
      }
      else if(pathname==='/api/users/preview'){if(request.method()==='PUT')Object.assign(user,request.postDataJSON());data=user;}
      else if(pathname==='/api/posts'&&request.method()==='POST'){submitted=request.postDataJSON();data={id:8,status:1};}
      else if(pathname==='/api/posts/8')data=post();
      else if(pathname.endsWith('/comments'))data={comments:[],pagination};
      else if(pathname.includes('/posts'))data={posts:postImage?[post()]:[],pagination:{...pagination,total:postImage?1:0}};
      else if(pathname.includes('tags')||pathname.includes('suggest'))data=[];
      else if(pathname.includes('unread'))data={total:0,count:0};
      return route.fulfill({json:{code:200,message:'isolated fixture',data}});
    }
    const extension=path.extname(pathname),file=extension?pathname:'/index.html';
    const target=path.resolve(dist,'.'+file);if(!target.startsWith(dist+path.sep))return route.fulfill({status:400,body:''});
    const types={'.html':'text/html','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.woff2':'font/woff2','.ico':'image/x-icon'};
    try {return route.fulfill({contentType:types[path.extname(file)]||'application/octet-stream',body:await readFile(target)});}
    catch {return route.fulfill({status:404,body:''});}
  });
  phase='页面验证';const verifyAt=Date.now();
  const response=await page.goto('https://community.test/explore',{waitUntil:'domcontentloaded'});assert.equal(response.status(),200);
  await expect(page.getByRole('dialog',{name:'认识一下社区里的你'})).toBeVisible();
  const image=await sharp({create:{width:2500,height:1500,channels:4,background:{r:55,g:110,b:80,alpha:0.7}}}).png().toBuffer();
  await page.getByLabel('选择社区头像').setInputFiles({name:'avatar.png',mimeType:'image/png',buffer:image});
  await page.getByRole('button',{name:'保存并进入'}).click();
  await expect(page.getByRole('dialog',{name:'认识一下社区里的你'})).not.toBeVisible();
  assert.equal(uploads[0].purpose,'avatar');assert.equal((await sharp(await readFile(media.localPath(uploads[0].result.mediaKey))).metadata()).width,512);
  await page.goto('https://community.test/publish',{waitUntil:'domcontentloaded'});
  await page.getByPlaceholder('请输入标题').fill('图片测试');
  await page.locator('.category-section .dropdown-toggle').click();
  await page.locator('.category-section .dropdown-option').first().click();
  await page.locator('.content-textarea').fill('图片正文测试');
  await page.locator('.multi-image-upload input[type=file]').setInputFiles({name:'post.png',mimeType:'image/png',buffer:image});
  await expect(page.locator('.multi-image-upload .image-item')).toHaveCount(1);
  await page.getByRole('button',{name:'存草稿',exact:true}).click();
  await expect.poll(()=>submitted?.images?.length).toBe(1);assert.equal(uploads.at(-1).purpose,'post');
  const metadata=await sharp(await readFile(media.localPath(uploads.at(-1).result.mediaKey))).metadata();assert.equal(metadata.width,1920);
  await page.waitForURL('**/draft-box');
  await page.goto('https://community.test/explore',{waitUntil:'domcontentloaded'});
  await expect(page.locator('.waterfall-item')).toHaveCount(1);
  await expect.poll(()=>fileRequests.some(url=>url.includes('variant=thumbnail'))).toBe(true);
  await page.locator('.waterfall-item .content-img').click();
  await expect.poll(()=>fileRequests.includes(postImage)).toBe(true);
  await page.setViewportSize({width:1440,height:960});
  await expect(page.locator('.detail-card').first()).toBeVisible();assert.deepEqual(errors,[]);
  timings.verificationMs=Date.now()-verifyAt;report={scope:'targeted image UI',viewports:[390,1440],...timings,server:'route fixtures; no listener',screenshots:0,retries:0};
} catch(error) {
  console.error(JSON.stringify({phase,wallMs:Date.now()-started,error:classifyFailure(error).code,detail:error.message}));process.exitCode=1;
} finally {
  const cleanupAt=Date.now();await browser?.close();if(directory)await rm(directory,{recursive:true,force:true});
  if(report)console.log(JSON.stringify({...report,cleanupMs:Date.now()-cleanupAt,wallMs:Date.now()-started}));
}
