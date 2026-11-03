/** Brand layout V2: QUICK=1 smoke; PHASE=before explicitly records baseline. */
import assert from "node:assert/strict";
import { mobileRoutes as allRoutes, assertMobileLayout } from "./testing/brand-contracts.mjs";
import { mkdir, writeFile } from "node:fs/promises";
import { selection, createRun, trackPage, resetPage, navigate, openMenu } from "./testing/brand-run.mjs";
const plan = selection([320,375,390,430,768,1024,1440], allRoutes);
const phase = process.env.PHASE === "before" && !plan.quick ? "before" : "after";
const run = createRun("brand-mobile-v2",plan);
const output = `${run.output}/${plan.quick ? "quick" : phase}`;
const results = {phase,scope:plan.scope,widths:{},menus:{},errors:[],hydration:[]};
async function prepare(page) {
  await page.route("**/api/v1/visitors", (route) => route.fulfill({ json: { enabled: true, count: 1234 } }));
  await page.route("**/api/account/check-in", (route) => route.fulfill({ json: { ok: true, checkin: { checkedInToday: false, totalDays: 7, lastCheckinDate: "2026-11-02" } } }));
  await page.route("**/api/account", (route) => route.fulfill({ json: { enabled: true, user: { id: "a".repeat(64), name: "小牛测试账号", publicNumber: 2600100, avatarUrl: null } } }));
  await page.route("**/api/community/status", (route) => route.fulfill({ json: { enabled: true } }));
  await page.route("**/api/announcements/current", (route) => route.fulfill({ json: { announcement: null } }));
  await page.route("**/api/v1/comments", (route) => route.fulfill({ json: { enabled: true, comments: [] } }));
}

const collect = (page) => page.evaluate(() => {
  const box = (selector) => {
    const node = document.querySelector(selector);
    if (!node) return null;
    const rect = node.getBoundingClientRect();
    return { x: +rect.x.toFixed(1), y: +rect.y.toFixed(1), w: +rect.width.toFixed(1), h: +rect.height.toFixed(1), bottom: +rect.bottom.toFixed(1) };
  };
  const headerNode = document.querySelector(".site-header");
  const innerNode = document.querySelector(".header-inner");
  const bannerNode = document.querySelector(".brand-banner");
  const inner = innerNode ? getComputedStyle(innerNode) : null;
  const pseudo = bannerNode ? getComputedStyle(bannerNode, "::before") : null;
  const items = Array.from(document.querySelectorAll(".main-nav > .nav-bubble, .main-nav > .nav-menu > .nav-menu-trigger, .main-nav > .nav-account-entry, .main-nav > .nav-account-placeholder")).map((node) => {
    const rect = node.getBoundingClientRect();
    return { label: node.textContent.trim() || "avatar", x: +rect.x.toFixed(1), y: +rect.y.toFixed(1), w: +rect.width.toFixed(1), h: +rect.height.toFixed(1) };
  });
  const rows = [...new Set(items.map((item) => Math.round(item.y)))];
  return {
    header: box(".site-header"),
    headerPosition: headerNode ? getComputedStyle(headerNode).position : null,
    inner: inner ? { padding: inner.padding, gap: inner.gap, grid: inner.gridTemplateColumns, rows: inner.gridTemplateRows } : null,
    brand: box(".brand"),
    logo: box(".brand-logo"),
    status: box(".header-community-status"),
    visitor: box(".visitor-banner"),
    checkin: box(".home-checkin-pill"),
    nav: box(".main-nav"),
    navRows: rows.length,
    items,
    account: box(".nav-account-entry, .nav-account-placeholder"),
    banner: bannerNode ? { w: +bannerNode.getBoundingClientRect().width.toFixed(1), h: +bannerNode.getBoundingClientRect().height.toFixed(1), pseudoInset: pseudo.inset, pseudoShadow: pseudo.boxShadow } : null,
    overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    navCurrent: Array.from(document.querySelectorAll(".main-nav > .nav-bubble.is-current, .main-nav > .nav-menu > .nav-menu-trigger.is-current")).map((node) => node.textContent.trim()).join(","),
  };
});


let browser;
try {
 browser = await run.start();
 if(plan.checks.includes("layout")) for(const width of plan.widths) {
  const context=await browser.newContext({viewport:{width,height:1000},isMobile:width<600,hasTouch:width<600});
  const page=await context.newPage();const clean=trackPage(page,results,`matrix-${width}`);await prepare(page);
  try { for(const route of plan.routes) await run.unit(`${route.name}-${width}`,page,async()=>{
   await resetPage(context,page);
   await navigate(page,run.base,route.path);
   const data=await collect(page);results.widths[`${route.name}-${width}`]=data;
   assertMobileLayout(`${route.name}-${width}`,data,width,phase);clean();
   await run.shot(page,`${output}/${route.name}-${width}-viewport.png`);
   const box=await page.locator(".site-header").boundingBox();
   await run.shot(page,`${output}/${route.name}-${width}-header.png`,{clip:{x:0,y:0,width,height:Math.ceil(box.y+box.height+18)}});
   clean();
  }); } finally {await run.cleanup(()=>context.close());}
 }
 if(plan.checks.includes("interaction")) for(const width of (plan.quick ? plan.widths : [390,320]).filter(w=>plan.widths.includes(w))) {
  const context=await browser.newContext({viewport:{width,height:1000},isMobile:width<600,hasTouch:width<600});
  const page=await context.newPage();const clean=trackPage(page,results,`menu-${width}`);await prepare(page);
  try {await run.unit(`menu-${width}`,page,async()=>{
   await navigate(page,run.base,"/danmu");
   const trigger=await openMenu(page,width);const panel=page.locator(".nav-menu.is-open .nav-menu-panel");
   const lock=await page.evaluate(()=>document.body.style.overflow);
   if(width<=760) assert.equal(lock,"hidden","mobile menu scroll lock missing");
   await page.keyboard.press("Escape");await panel.waitFor({state:"hidden"});
   const restored=await page.evaluate(()=>document.body.style.overflow);
   const focusReturned=await trigger.evaluate(node=>node===document.activeElement);
   assert.equal(restored,"");assert(focusReturned,"menu focus not restored");
   results.menus[width]={lock,restored,focusReturned};clean();
  });}finally{await run.cleanup(()=>context.close());}
 }
 console.log(JSON.stringify({scope:plan.scope,phase,units:Object.keys(results.widths).length,menus:results.menus,errors:results.errors,hydration:results.hydration}));
} finally {
 try {await mkdir(output,{recursive:true});await writeFile(`${output}/${plan.scope === "targeted" ? "targeted-" : ""}results.json`,JSON.stringify(results,null,2));}
 finally {await run.finish();}
}
