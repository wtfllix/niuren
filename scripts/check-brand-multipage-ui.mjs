/** Brand multipage: QUICK=1 smoke, otherwise complete original acceptance. */
import { multipageRoutes as allRoutes, assertMultipageLayout } from "./testing/brand-contracts.mjs";
import { expect } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import { selection, createRun, trackPage, resetPage, navigate, ready, openMenu } from "./testing/brand-run.mjs";
const now = "2026-11-03T03:00:00.000Z";
const danmuTop = [
  { rank: 1, content: "牛人牛大了！", messageCount: 128, share: 0.18 },
  { rank: 2, content: "这也太可爱了吧，牛崽冲！", messageCount: 96, share: 0.14 },
  { rank: 3, content: "苏弟今天状态真好", messageCount: 82, share: 0.11 },
  { rank: 4, content: "户外下一站去哪里？", messageCount: 61, share: 0.08 },
  { rank: 5, content: "这段必须剪进合集", messageCount: 54, share: 0.07 },
  { rank: 6, content: "牛棚夜话开始了", messageCount: 47, share: 0.06 },
];
const danmuWindows = ["1m", "5m", "10m"].map((window, index) => ({
  window,
  from: now,
  to: now,
  totalMessages: [36, 128, 302][index],
  dataComplete: true,
  items: danmuTop.slice(0, 3).map((item) => ({ rank: item.rank, content: item.content, messageCount: item.messageCount, share: item.share })),
}));
const danmuHotItems = danmuTop.map((item, index) => ({
  id: `hot-${index + 1}`,
  content: item.content,
  firstSeenDate: "2026-10-20",
  lastSeenDate: "2026-11-03",
  totalMessageCount: 120 - index * 12,
  activeSessionCount: 9 - index,
  likeCount: 88 - index * 7,
  favoriteCount: 32 - index * 3,
  likedByViewer: false,
  favoritedByViewer: false,
}));


const plan=selection([1440,1024,768,390,320],allRoutes);
const run=createRun("brand-multipage",plan);
const output=plan.quick?`${run.output}/quick`:run.output;
const BEFORE_WIDTHS=new Set([1440,390]);
const results={scope:plan.scope,widths:{},before:{},interactions:{},isolation:{},errors:[],hydration:[]};
async function prepare(page, options = {}) {
  const state = { visitorResponses: 0 };
  await page.addInitScript(() => {
    try {
      sessionStorage.setItem("niuren-home-login-prompt-dismissed", "1");
      sessionStorage.setItem("niuren-music-audio-route", "2");
    } catch {}
  });
  await page.route("**/api/v1/visitors", (route) => {
    state.visitorResponses += 1;
    return route.fulfill({ json: { enabled: true, count: 1234 } });
  });
  await page.route("**/api/account/check-in", (route) => route.fulfill({
    json: { ok: true, checkin: { checkedInToday: false, totalDays: 7, lastCheckinDate: "2026-11-02" } },
  }));
  await page.route("**/api/account", (route) => route.fulfill({
    json: options.guest
      ? { enabled: true, user: null }
      : { enabled: true, user: { id: "a".repeat(64), name: "小牛测试账号", email: "ui@example.com", publicNumber: 2600100, avatarUrl: null } },
  }));
  await page.route("**/api/community/status", (route) => route.fulfill({ json: { enabled: true } }));
  await page.route("**/api/announcements/current", (route) => route.fulfill({ json: { announcement: null } }));
  await page.route("**/api/v1/comments", (route) => route.fulfill({ json: { enabled: true, comments: [] } }));
  await page.route("**/api/v1/event-ratings", (route) => route.fulfill({ json: { enabled: false, ratings: [] } }));
  await page.route("**/api/v1/notes*", (route) => route.fulfill({ json: { enabled: true, notes: [], total: 0 } }));
  await page.route("**/api/v1/danmu/live", (route) => route.fulfill({
    json: {
      enabled: true, testMode: false, generatedAt: now,
      room: { roomId: "room-1", anchorName: "牛人", liveStatus: "live", collectorStatus: "listening", title: "今晚八点，牛棚夜话", category: "户外", lastCheckedAt: now, lastMessageAt: now },
    },
  }));
  await page.route("**/api/v1/danmu/message-counts*", (route) => route.fulfill({
    json: {
      scope: "3d", from: now, to: now, interval: "1m", generatedAt: now, dataComplete: null,
      items: [{ bucketAt: now, messageCount: 36 }],
      summary: { messageCount: 466, uniqueSenders: null, activeSessionCount: null, peak: { bucketAt: now, messageCount: 36 } },
    },
  }));
  await page.route("**/api/v1/danmu/realtime-top-messages", (route) => route.fulfill({ json: { asOf: now, generatedAt: now, windows: danmuWindows } }));
  await page.route("**/api/v1/danmu/top-messages*", (route) => route.fulfill({
    json: {
      scope: "session", date: null,
      session: { status: "active", startedAt: now, endedAt: null, title: "牛棚夜话" },
      generatedAt: now, dataComplete: true, items: danmuTop,
    },
  }));
  await page.route("**/api/v1/danmu/hot*", (route) => route.fulfill({
    json: { enabled: true, interactionsEnabled: true, generatedAt: now, sort: "messages", items: danmuHotItems, collectionNote: "人工精选 · 每日更新" },
  }));
  await page.route("**/api/v1/danmu/hot/*/reaction", (route) => route.fulfill({ json: { ok: true } }));
  return state;
}

const collect = (page) => page.evaluate(() => {
  const rect = (node) => {
    if (!node) return null;
    const box = node.getBoundingClientRect();
    return { x: +box.x.toFixed(2), y: +box.y.toFixed(2), width: +box.width.toFixed(2), height: +box.height.toFixed(2), bottom: +box.bottom.toFixed(2), right: +box.right.toFixed(2) };
  };
  const style = (node) => {
    if (!node) return null;
    const computed = getComputedStyle(node);
    return { backgroundImage: computed.backgroundImage, backgroundColor: computed.backgroundColor, borderColor: computed.borderColor, boxShadow: computed.boxShadow, fontFamily: computed.fontFamily, position: computed.position, borderRadius: computed.borderRadius };
  };
  const header = document.querySelector(".site-header");
  const current = Array.from(document.querySelectorAll(".main-nav > [aria-current=\"page\"]")).map((node) => node.textContent.trim().replace(/\s+/g, " "));
  const banner = document.querySelector(".brand-banner");
  const bannerStyle = banner ? getComputedStyle(banner, "::before") : null;
  return {
    header: rect(header),
    headerStyle: style(header),
    current,
    banner: rect(banner),
    bannerPseudo: bannerStyle ? { content: bannerStyle.content, inset: bannerStyle.inset, backgroundImage: bannerStyle.backgroundImage } : null,
    heading: rect(document.querySelector("main h1")),
    headingStyle: style(document.querySelector("main h1")),
    launcher: style(document.querySelector(".music-launcher")),
    brandAttr: header?.parentElement?.getAttribute("data-niu-brand") ?? null,
    homeAttr: header?.parentElement?.getAttribute("data-niu-home") ?? null,
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  };
});


let browser;
try {
 browser=await run.start();
 if(plan.checks.includes("layout")) for(const width of plan.widths) {
  const context=await browser.newContext({viewport:{width,height:1000},isMobile:width<600,hasTouch:width<600});
  const page=await context.newPage();const clean=trackPage(page,results,`matrix-${width}`);await prepare(page);
  try{for(const route of plan.routes)await run.unit(`${route.name}-${width}`,page,async()=>{
   await resetPage(context,page);await navigate(page,run.base,route.path);
   const data=await collect(page);results.widths[`${route.name}-${width}`]=data;
   assertMultipageLayout(`${route.name}-${width}`,data,width,route);clean();
   await run.shot(page,`${output}/after/${route.name}-${width}.png`);
   if(!plan.quick && BEFORE_WIDTHS.has(width) && route.path!=="/") {
    await page.evaluate(()=>document.querySelectorAll("[data-niu-brand]").forEach(n=>n.removeAttribute("data-niu-brand")));
    // Reading computed geometry forces style recalculation; no fixed delay needed.
    const before=await collect(page);results.before[`${route.name}-${width}`]=before;
    expect(before.brandAttr,`${route.name}-${width} baseline scope`).toBeNull();
    expect(before.headerStyle.backgroundImage,`${route.name}-${width} baseline material`).not.toBe(data.headerStyle.backgroundImage);
    await run.shot(page,`${output}/before/${route.name}-${width}.png`);
   }
   clean();
  });}finally{await run.cleanup(()=>context.close());}
 }
 if(plan.checks.includes("interaction"))for(const width of [1440,390].filter(w=>plan.widths.includes(w))) {
  const context=await browser.newContext({viewport:{width,height:1000},isMobile:width<600,hasTouch:width<600});
  const page=await context.newPage();const clean=trackPage(page,results,`interaction-${width}`);const state=await prepare(page);
  try{await run.unit(`interaction-${width}`,page,async()=>{
   await navigate(page,run.base,"/danmu");
   const trigger=await openMenu(page,width);const panel=page.locator(".site-drawer-layer.is-visible .site-drawer");
   const menu={visible:true,items:await panel.locator(".site-drawer-link").count(),position:await panel.evaluate(n=>getComputedStyle(n).position),zIndex:await panel.evaluate(n=>getComputedStyle(n).zIndex),
    inside:await panel.evaluate(n=>{const b=n.getBoundingClientRect();const hit=document.elementFromPoint(b.left+b.width/2,Math.max(1,b.top+12));return Boolean(hit&&n.contains(hit));})};
   expect(menu.inside,`${width} menu hit test`).toBe(true);
   expect(menu.items,`${width} menu entries`).toBeGreaterThan(3);
    expect(menu.position).toBe("absolute");
   if(width===390) {menu.bodyOverflow=await page.evaluate(()=>document.body.style.overflow);expect(menu.bodyOverflow).toBe("hidden");}
   clean();await run.shot(page,`${output}/after/menu-${width}.png`);
   if(width===390) {
    await page.locator(".site-drawer-backdrop").dispatchEvent("click");await expect(panel).toHaveCount(0);menu.closed=true;
    await expect.poll(()=>page.evaluate(()=>document.body.style.overflow)).toBe("");
    await trigger.click();await expect(panel).toBeVisible();
   }
   await page.keyboard.press("Escape");await expect(panel).toHaveCount(0);menu.escape=true;
   if(width===1440) {
    await page.mouse.move(0,0);await trigger.focus();await page.keyboard.press("Enter");await expect(panel).toBeVisible();
    await page.keyboard.press("Tab");menu.keyboardEntered=await panel.evaluate(n=>n.contains(document.activeElement));expect(menu.keyboardEntered).toBe(true);
    await page.keyboard.press("Escape");await expect(panel).toHaveCount(0);
   }
   await expect(trigger).toBeFocused();menu.focusReturned=true;
   const visitorBefore=state.visitorResponses;
   await page.locator(".site-header").evaluate(n=>{n.dataset.qaPersistent="1";});
   await page.mouse.move(0,0);await openMenu(page,width);
   await page.getByRole("button",{name:"互动"}).click();
   const destination=plan.quick?{name:"夯拉榜",path:"/ranking"}:{name:"想对牛人说",path:"/say"};
   const link=panel.locator(`a[href="${destination.path}"]`);await link.click();
   await page.waitForURL(url=>url.pathname===destination.path);await ready(page);
   await expect(page.locator(".site-drawer-category-trigger.is-current")).toContainText("互动");menu.sayCurrent=true;
   await expect(page.locator(".site-header")).toHaveAttribute("data-qa-persistent","1");
   menu.visitorStableAfterNavigation=state.visitorResponses===visitorBefore;expect(menu.visitorStableAfterNavigation).toBe(true);
   await page.locator(".main-nav").getByRole("link",{name:"主页",exact:true}).click();await page.waitForURL(url=>url.pathname==="/");await ready(page);
   await expect(page.locator('.main-nav > [aria-current="page"]')).toHaveText("主页");menu.homeCurrent=true;
   await expect(page.locator(".site-header")).toHaveAttribute("data-qa-persistent","1");
   menu.visitorStableAfterReturn=state.visitorResponses===visitorBefore;expect(menu.visitorStableAfterReturn).toBe(true);
   clean();await run.shot(page,`${output}/after/cross-route-${width}.png`);results.interactions[width]=menu;
  });}finally{await run.cleanup(()=>context.close());}
 }
 if(plan.checks.includes("account"))for(const guest of [false,true]) {
  const context=await browser.newContext({viewport:{width:1440,height:900}});const page=await context.newPage();const label=`account-${guest?"guest":"user"}`;
  const clean=trackPage(page,results,label);await prepare(page,{guest});
  try{await run.unit(label,page,async()=>{
   await navigate(page,run.base,"/danmu",{guest});
   const accountLabels=await page.locator(".main-nav .nav-account-entry").evaluateAll(ns=>ns.map(n=>n.getAttribute("aria-label")));
   expect(accountLabels).toEqual([guest?"邮箱登录":"我的账号"]);
   results.interactions[label]={accountLabels,headerHeight:await page.locator(".site-header").evaluate(n=>n.getBoundingClientRect().height)};
   clean();await run.shot(page,`${output}/after/${label}.png`);
  });}finally{await run.cleanup(()=>context.close());}
 }
 if(plan.checks.includes("reduced")) {
  const context=await browser.newContext({viewport:{width:1440,height:900},reducedMotion:"reduce"});const page=await context.newPage();const clean=trackPage(page,results,"reduced");await prepare(page);
  try{await run.unit("reduced",page,async()=>{
   await navigate(page,run.base,"/danmu");const trigger=await openMenu(page,1440);
   const data=await trigger.evaluate(n=>({transform:new DOMMatrix(getComputedStyle(n).transform).m42,transition:getComputedStyle(n).transitionDuration}));
   expect(data.transform).toBe(0);results.interactions.reducedMotion=data;clean();
  });}finally{await run.cleanup(()=>context.close());}
 }
 if(plan.checks.includes("isolation"))for(const [name,path]of [["manage","/manage"],["design-lab","/design-lab"],["companion","/companion"],["merge-calf","/games/merge-calf"]]) {
  const context=await browser.newContext({viewport:{width:1440,height:900}});const page=await context.newPage();const clean=trackPage(page,results,name);await prepare(page);
  try{await run.unit(`isolation-${name}`,page,async()=>{
   await navigate(page,run.base,path,{shell:false});
   const data=await page.evaluate(()=>({header:Boolean(document.querySelector(".site-header")),brandAttrs:document.querySelectorAll("[data-niu-brand]").length,headerBackground:document.querySelector(".site-header")?getComputedStyle(document.querySelector(".site-header")).backgroundImage:null}));
   expect(data.header,`${name} header isolation`).toBe(name==="manage");expect(data.brandAttrs,`${name} leaked scope`).toBe(0);results.isolation[name]=data;clean();
  });}finally{await run.cleanup(()=>context.close());}
 }
 console.log(JSON.stringify({scope:plan.scope,layoutUnits:Object.keys(results.widths).length,interactions:results.interactions,isolation:results.isolation,errors:results.errors,hydration:results.hydration}));
}finally{
 try {await mkdir(output,{recursive:true});await writeFile(`${output}/${plan.scope === "targeted" ? "targeted-" : ""}results.json`,JSON.stringify(results,null,2));}
 finally {await run.finish();}
}
