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
async function pageFor({fallback=false,reduced=false,mobile=false,touch=false}={}) {
  const context=await browser.newContext({viewport:mobile?{width:390,height:844}:{width:1200,height:850},hasTouch:touch,reducedMotion:reduced?'reduce':'no-preference'});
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

  // V6: the backdrop pauses the automatic exit, resume restarts it from 3s.
  const pause=await pageFor({reduced:true});
  let pauseHits=0;await pause.route('https://**.bilibili.com/**',async route=>{pauseHits++;await route.abort('aborted');});
  await start(pause);await pause.locator(phase('ready')).waitFor({timeout:5000});
  assert.equal(await pause.locator('.tm-action-secondary').count(),0,'Resume button is visible before pausing');
  await pause.mouse.click(8,420);
  await pause.locator('.tm-countdown-text',{hasText:'已暂停自动跳转'}).waitFor({timeout:2000});
  assert.equal(await pause.locator('.time-machine-overlay').getAttribute('data-state'),'paused');
  assert.equal(await pause.locator('.tm-action-secondary').count(),1,'Resume button missing while paused');
  await pause.waitForTimeout(300);
  const frozen=await pause.locator('.tm-progress-fill').evaluate(el=>getComputedStyle(el).transform);
  await pause.waitForTimeout(3300);
  assert.equal(pauseHits,0,'Paused countdown still navigated');
  assert.equal(await pause.locator('.tm-progress-fill').evaluate(el=>getComputedStyle(el).transform),frozen,'Paused progress bar kept moving');
  const pauseResumeAt=Date.now();await pause.locator('.tm-action-secondary').click();
  for(let i=0;i<60&&pauseHits===0;i++)await pause.waitForTimeout(100);
  assert(pauseHits>0,'Resumed countdown never navigated');
  assert(Date.now()-pauseResumeAt>=2400,`Resumed countdown started too early: ${Date.now()-pauseResumeAt}ms`);
  await pause.getByText('自动跳转未成功，').waitFor({timeout:4000});
  reports.pause={backdropPaused:true,noNavigationWhilePaused:true,progressFrozen:true,resumedFromThreeSeconds:true};
  await pause.context().close();

  // A real card click still goes straight to Bilibili and never pauses.
  const card=await pageFor({reduced:true});
  let cardHits=0;await card.route('https://**.bilibili.com/**',async route=>{cardHits++;await new Promise(resolve=>setTimeout(resolve,1200));await route.abort('aborted');});
  await start(card);await card.locator(phase('ready')).waitFor({timeout:5000});
  await card.locator('.tm-card').click();
  await card.waitForTimeout(400);
  assert.equal(await card.locator('.tm-countdown-text',{hasText:'已暂停'}).count(),0,'Card click paused the countdown');
  assert(cardHits>=1,'Card click did not navigate');
  reports.cardClick={immediateNavigation:true,noPause:true};
  await card.context().close();

  // Continuing replays the whole flight and lands on another memory.
  const again=await pageFor({fallback:true});
  await again.route('https://**.bilibili.com/**',route=>route.abort('aborted'));
  await start(again);await again.locator(phase('ready')).waitFor({timeout:20000});
  const firstHref=await again.locator('.tm-card').getAttribute('href');
  await again.evaluate(()=>{
    window.__tmV6=[];
    new MutationObserver(()=>{
      const el=document.querySelector('.time-machine-overlay');
      const last=window.__tmV6.at(-1);
      if(el&&last!==el.dataset.phase)window.__tmV6.push(el.dataset.phase);
    }).observe(document.body,{subtree:true,attributes:true,attributeFilter:['data-phase']});
  });
  await again.locator('.tm-action-primary').click();
  await again.locator(phase('startup')).waitFor({timeout:3000});
  assert.notEqual(await again.locator('.time-machine-overlay').getAttribute('data-state'),'paused','Continue button paused the ride');
  assert.equal(await again.locator('.time-machine-overlay').count(),1,'Continue started more than one overlay');
  await again.locator(phase('ready')).waitFor({timeout:20000});
  const continuedPhases=await again.evaluate(()=>window.__tmV6);
  for(const name of ['startup','accelerate','tunnel','arrival','reveal','ready'])assert(continuedPhases.includes(name),`Continued flight missed phase ${name}`);
  const secondHref=await again.locator('.tm-card').getAttribute('href');
  assert.notEqual(secondHref,firstHref,'Continue immediately repeated the current video');
  assert.equal(await again.locator('.time-machine-overlay').count(),1,'Continue left duplicate overlays');
  await again.waitForTimeout(400);
  assert.notEqual(await again.locator('.tm-progress-fill').evaluate(el=>getComputedStyle(el).transform),'matrix(1, 0, 0, 1, 0, 0)','Countdown did not restart after continue');
  await cancel(again);
  reports.continueTravel={fullFlightReplay:true,newVideo:true,singleOverlay:true};
  await again.context().close();

  // Rapid double activation must not stack timers or flights.
  const rapid=await pageFor({reduced:true});
  let rapidHits=0;await rapid.route('https://**.bilibili.com/**',async route=>{rapidHits++;await route.abort('aborted');});
  await start(rapid);await rapid.locator(phase('ready')).waitFor({timeout:5000});
  const rapidHref=await rapid.locator('.tm-card').getAttribute('href');
  await rapid.evaluate(()=>{const button=document.querySelector('.tm-action-primary');button.click();button.click();});
  await rapid.waitForFunction(previous=>document.querySelector('.tm-card')?.getAttribute('href')!==previous,rapidHref);
  await rapid.locator(phase('ready')).waitFor({timeout:5000});
  assert.equal(await rapid.locator('.time-machine-overlay').count(),1,'Rapid continue created duplicate overlays');
  assert.notEqual(await rapid.locator('.tm-card').getAttribute('href'),rapidHref,'Rapid continue did not change the video');
  assert.equal(await rapid.locator('.tm-countdown-text',{hasText:'已暂停'}).count(),0,'Continue button paused the ride');
  await cancel(rapid);await rapid.waitForTimeout(3400);
  assert.equal(rapidHits,0,'Cancelled ride navigated late');
  reports.rapidContinue={singleOverlay:true,cancelClearsTimers:true};
  await rapid.context().close();

  // Touch on the backdrop pauses; touching the card still opens Bilibili.
  const touch=await pageFor({mobile:true,reduced:true,touch:true});
  let touchHits=0;await touch.route('https://**.bilibili.com/**',async route=>{touchHits++;await route.abort('aborted');});
  await start(touch);await touch.locator(phase('ready')).waitFor({timeout:5000});
  await touch.touchscreen.tap(195,80);
  await touch.locator('.tm-countdown-text',{hasText:'已暂停自动跳转'}).waitFor({timeout:2000});
  assert.equal(await touch.locator('.time-machine-overlay').getAttribute('data-state'),'paused');
  await touch.waitForTimeout(3300);
  assert.equal(touchHits,0,'Touch pause did not stop navigation');
  await touch.locator('.tm-card').tap();
  for(let i=0;i<30&&touchHits===0;i++)await touch.waitForTimeout(100);
  assert(touchHits>=1,'Card tap did not navigate while paused');
  reports.touch={backdropPaused:true,noNavigationWhilePaused:true,cardTapNavigates:true};
  await touch.context().close();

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
  const result={reports,errors};
  await fs.writeFile(output+'/v6-report.json',JSON.stringify(result,null,2));
  console.log(JSON.stringify(result,null,2));
} finally {await browser.close();}
