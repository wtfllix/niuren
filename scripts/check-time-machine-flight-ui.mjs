import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';

const base = process.env.TIME_MACHINE_UI_URL || 'http://127.0.0.1:4178';
const output = 'artifacts/time-machine';
await fs.mkdir(output, {recursive:true});
const browser = await chromium.launch({headless:true,args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']});
const videos = JSON.parse(await fs.readFile('content/videos.json','utf8'));
const events = JSON.parse(await fs.readFile('content/timeline-events.json','utf8')).sort((a,b)=>a.date.localeCompare(b.date));
const entry = '.time-machine-button';
const phase = value => `.time-machine-overlay[data-phase="${value}"]`;
const errors = [];
const reports = {};
async function pageFor({fallback=false,reduced=false,mobile=false}={}) {
  const context=await browser.newContext({viewport:mobile?{width:390,height:844}:{width:1200,height:850},reducedMotion:reduced?'reduce':'no-preference'});
  await context.addInitScript(({fallback})=>{
    window.__tmContexts=[];window.__tmHidden=false;
    const original=HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext=function(kind,...args){
      if(fallback && /webgl/.test(kind)) return null;
      const result=original.call(this,kind,...args);
      if(/webgl/.test(kind) && result) window.__tmContexts.push(result);
      return result;
    };
    Object.defineProperty(document,'hidden',{configurable:true,get:()=>window.__tmHidden});
  },{fallback});
  const page=await context.newPage();page.on('pageerror',error=>errors.push(error.message));
  await page.goto(base+'/?preview=v4-ui',{waitUntil:'domcontentloaded'});
  await page.locator(entry).waitFor();
  return page;
}
async function visibility(page,hidden){await page.evaluate(hidden=>{window.__tmHidden=hidden;document.dispatchEvent(new Event('visibilitychange'));},hidden);}
async function start(page){await page.locator(entry).evaluate(button=>{button.click();button.click();});await page.locator('.time-machine-overlay').waitFor();assert.equal(await page.locator('.time-machine-overlay').count(),1);}
async function cancel(page){await page.locator('.tm-cancel').click();await page.locator('.time-machine-overlay').waitFor({state:'detached'});assert.notEqual(await page.evaluate(()=>document.body.style.overflow),'hidden');}

try {
  const normal=await pageFor();
  assert.equal(await normal.evaluate(()=>window.__tmContexts.length),0,'WebGL must not initialize before the click');
  await normal.evaluate(()=>{
    window.__tmPhases=[];
    new MutationObserver(()=>{
      const e=document.querySelector('.time-machine-overlay');
      if(e && window.__tmPhases.at(-1)?.phase!==e.dataset.phase)window.__tmPhases.push({phase:e.dataset.phase,time:performance.now(),view:document.querySelector('.tm-pilot-image[data-active="true"]')?.getAttribute('src')});
    }).observe(document.body,{subtree:true,attributes:true,childList:true,attributeFilter:['data-phase']});
  });
  let attempts=0,resolveNavigation;
  const navigation=new Promise(resolve=>{resolveNavigation=resolve;});
  await normal.route('https://**.bilibili.com/**',async route=>{attempts++;resolveNavigation(Date.now());await route.abort('aborted');});
  await start(normal);
  await normal.locator(phase('ready')).waitFor({timeout:20000});
  await visibility(normal,true);
  const sequence=await normal.evaluate(()=>window.__tmPhases);
  for(const name of ['startup','accelerate','tunnel','arrival','reveal','ready']) assert(sequence.some(e=>e.phase===name),`Missing phase ${name}`);
  assert(sequence.find(e=>e.phase==='startup').view.includes('front'));
  assert(sequence.find(e=>e.phase==='accelerate').view.includes('fly'));
  assert(sequence.find(e=>e.phase==='tunnel').view.includes('back'));
  assert(sequence.find(e=>e.phase==='arrival').view.includes('front'));
  const revealTime=sequence.find(e=>e.phase==='reveal').time;
  const readyTime=sequence.find(e=>e.phase==='ready').time;
  assert(readyTime-revealTime>=480,'Countdown starts before card entrance completes');
  const href=await normal.locator('.tm-card').getAttribute('href');
  const video=videos.find(v=>v.bilibiliUrl===href);assert(video,'Unknown video URL');
  const node=events.find(e=>e.videoIds.includes(video.id));assert(node);
  assert.equal(await normal.locator('.tm-card-title').textContent(),video.title);
  const expectedDate=new Intl.DateTimeFormat('zh-CN',{year:'numeric',month:'long',day:'numeric',timeZone:'Asia/Shanghai'}).format(new Date(node.date+'T00:00:00+08:00'));
  assert.equal(await normal.locator('.tm-heading strong').textContent(),expectedDate);
  if(video.coverImage) assert((await normal.locator('.tm-cover-img').getAttribute('src')).includes(encodeURIComponent(video.coverImage)));
  assert.equal(await normal.locator('.tm-card').evaluate(e=>getComputedStyle(e).opacity),'1');
  await normal.screenshot({path:output+'/v4-reveal.png'});
  await normal.waitForTimeout(3250);assert.equal(attempts,0,'Hidden tab countdown kept running');
  const resumeAt=Date.now();await visibility(normal,false);
  const navigatedAt=await navigation;
  assert(navigatedAt-resumeAt>=2700,'Countdown lost visible time');
  await normal.getByText('自动跳转未成功，').waitFor({timeout:4000});
  assert.equal(await normal.locator('.tm-countdown-failed a').getAttribute('href'),href);
  assert(await normal.evaluate(()=>window.__tmContexts.length>0 && window.__tmContexts.every(gl=>gl.isContextLost())),'WebGL resources not released after reveal');
  await cancel(normal);
  reports.normal={allPhases:true,realMetadata:true,countdownAfterEntrance:true,hiddenTabPaused:true,visibleCountdownMs:navigatedAt-resumeAt,fallbackLink:true,webglReleased:true};
  await normal.context().close();

  const fallback=await pageFor({fallback:true});
  let unwanted=0;await fallback.route('https://**.bilibili.com/**',r=>{unwanted++;return r.abort('aborted');});
  const cancellations=[];
  for(const name of ['startup','accelerate','tunnel','arrival','reveal','ready']){
    await start(fallback);await fallback.locator(phase(name)).waitFor({timeout:10000});
    if(name==='tunnel') {assert.equal(await fallback.locator('.tm-flight-scene').getAttribute('data-graphics'),'fallback');await visibility(fallback,true);await fallback.screenshot({path:output+'/v4-fallback.png'});await visibility(fallback,false);}
    await cancel(fallback);cancellations.push(name);
  }
  await fallback.waitForTimeout(3300);assert.equal(unwanted,0,'Cancelled timer navigated');
  reports.fallback={webglUnavailable:true,cancellations,noLateNavigation:true};
  await fallback.context().close();

  const mobile=await pageFor({mobile:true,fallback:true});
  await start(mobile);await mobile.locator(phase('tunnel')).waitFor();await visibility(mobile,true);
  await mobile.screenshot({path:output+'/v4-mobile-flight.png'});await visibility(mobile,false);
  await mobile.locator(phase('ready')).waitFor();await visibility(mobile,true);
  for(const viewport of [{width:390,height:844},{width:320,height:720},{width:844,height:390}]){
    await mobile.setViewportSize(viewport);
    assert.equal(await mobile.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    const bounds=await mobile.locator('.tm-card').boundingBox();assert(bounds.x>=0 && bounds.x+bounds.width<=viewport.width);
    assert(await mobile.locator('.tm-cancel').isVisible());
  }
  await mobile.setViewportSize({width:390,height:844});await mobile.screenshot({path:output+'/v4-mobile-card.png'});await cancel(mobile);
  reports.mobile={portraitAndLandscape:true,cardVisible:true,cancelReachable:true,noOverflow:true};await mobile.context().close();

  const reduced=await pageFor({reduced:true});await start(reduced);await reduced.locator(phase('ready')).waitFor({timeout:2000});
  assert.equal(await reduced.locator('.tm-pilot-flight').count(),0);assert.equal(await reduced.evaluate(()=>window.__tmContexts.length),0);
  await reduced.route('https://**.bilibili.com/**',r=>r.fulfill({status:200,contentType:'text/html',body:'<title>Bilibili destination</title>'}));
  await reduced.locator('.tm-card').focus();await Promise.all([reduced.waitForURL('https://**.bilibili.com/**'),reduced.keyboard.press('Enter')]);
  assert.equal(reduced.context().pages().length,1);reports.reduced={noHighSpeedFlight:true,noWebGL:true,keyboardImmediateNavigation:true};await reduced.context().close();

  const broken=await pageFor({fallback:true});
  await broken.route('**/images/time-machine/time-machine-*.webp',r=>r.abort('failed'));
  await start(broken);await broken.locator(phase('ready')).waitFor({timeout:4000});
  assert.equal(await broken.locator('.tm-pilot-flight').count(),0);await cancel(broken);
  reports.brokenAssets={cardStillUsable:true};await broken.context().close();
  assert.deepEqual(errors,[],'Uncaught browser errors');
  console.log(JSON.stringify({reports,errors},null,2));
} finally {await browser.close();}
