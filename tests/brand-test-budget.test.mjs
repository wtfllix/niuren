import { describe, it, expect, vi } from "vitest";
import { selection, navigate, resetPage, createRun, trackPage } from "../scripts/testing/brand-run.mjs";
import { mobileRoutes, multipageRoutes, assertMobileLayout, assertMultipageLayout } from "../scripts/testing/brand-contracts.mjs";

describe("brand validation budgets and retained coverage", () => {
  it.each([[mobileRoutes,[320,375,390,430,768,1024,1440],28],[multipageRoutes,[1440,1024,768,390,320],70]])("keeps the full matrix and selects six QUICK render units", (routes,widths,total) => {
    const full=selection(widths,routes,{});
    expect(full.routes.length*full.widths.length).toBe(total);
    expect(full.scope).toBe("full");
    expect(full.checks).toEqual(["layout","interaction","account","reduced","isolation"]);
    const quick=selection(widths,routes,{QUICK:"1"});
    expect(quick.widths).toEqual([390,1440]);
    expect(quick.routes.map(r=>r.path)).toEqual(["/","/danmu","/ranking"]);
    expect(quick.checks).toEqual(["layout","interaction"]);
  });
  it("supports explicit impact selection without labeling it complete regression", () => {
    const plan=selection([1440,390,320],multipageRoutes,{QUICK:"1",ROUTES:"privacy",WIDTHS:"320",CHECKS:"layout"});
    expect(plan.routes.map(r=>r.path)).toEqual(["/privacy"]);expect(plan.widths).toEqual([320]);expect(plan.scope).toBe("targeted");
    expect(()=>selection([390],mobileRoutes,{ROUTES:"unknown"})).toThrow(/ROUTES/);
    expect(()=>selection([390],mobileRoutes,{WIDTHS:"390,390"})).toThrow(/Duplicate/);
    expect(()=>selection([390],mobileRoutes,{CHECKS:"skip-everything"})).toThrow(/CHECKS/);
  });
  const mobile=()=>({header:{h:165.7},overflow:false,items:Array.from({length:4},()=>({h:44})),account:{h:44},navRows:2,headerPosition:"relative",banner:{pseudoInset:"-7px -8px",pseudoShadow:"none"}});
  it("QUICK keeps mobile height, touch targets, entry count, overflow and banner constraints",()=>{
    expect(()=>assertMobileLayout("home-390",mobile(),390)).not.toThrow();
    for(const mutate of [d=>{d.header.h=177;},d=>{d.items[0].h=43;},d=>{d.items.pop();},d=>{d.overflow=true;},d=>{d.navRows=3;},d=>{d.banner.pseudoInset="-13px -12px";}]) {
      const data=mobile();mutate(data);expect(()=>assertMobileLayout("home-390",data,390)).toThrow(/home-390/);
    }
  });
  const multi=()=>({header:{height:165.7},brandAttr:"v1",scrollWidth:390,clientWidth:390,current:[],banner:{x:0,right:390},bannerPseudo:{content:'""'}});
  it("retains multipage geometry/current-page assertions and rejects invalid pages",()=>{
    const danmuRoute=multipageRoutes.find(r=>r.name==="danmu");
    expect(()=>assertMultipageLayout("danmu-390",multi(),390,danmuRoute)).not.toThrow();
    for(const mutate of [d=>{d.header=null;},d=>{d.header.height=171;},d=>{d.scrollWidth=391;},d=>{d.brandAttr=null;},d=>{d.current=["工具"];},d=>{d.banner.right=391;}]) {
      const data=multi();mutate(data);expect(()=>assertMultipageLayout("danmu-390",data,390,danmuRoute)).toThrow();
    }
  });
  it("rejects an HTTP error page before waiting for hydration or screenshots",async()=>{
    const page={goto:vi.fn(async()=>({status:()=>404})),locator:vi.fn()};
    await expect(navigate(page,"http://localhost:3100","/missing")).rejects.toThrow(/HTTP status/);
    expect(page.locator).not.toHaveBeenCalled();
  });
  it("clears cookies and both web stores before reusing a matrix page",async()=>{
    const clear=vi.fn();const context={clearCookies:vi.fn(async()=>{})};
    vi.stubGlobal("localStorage",{clear});vi.stubGlobal("sessionStorage",{clear});
    try {
      await resetPage(context,{url:()=>"http://localhost:3100/",evaluate:async fn=>fn(),mouse:{move:async()=>{}}});
      expect(context.clearCookies).toHaveBeenCalledOnce();expect(clear).toHaveBeenCalledTimes(2);
    }finally{vi.unstubAllGlobals();}
  });
  it("QUICK never requests a normal screenshot",async()=>{
    const plan=selection([390,1440],mobileRoutes,{QUICK:"1"});
    const run=createRun("brand-policy-test",plan,{});
    const page={screenshot:vi.fn()};
    await run.shot(page,"/tmp/unused-quick.png");
    expect(page.screenshot).not.toHaveBeenCalled();expect(run.metrics.screenshots).toBe(0);
  });
  it("does not swallow page errors between reused units",()=>{
    const handlers={};const result={errors:[],hydration:[]};
    const clean=trackPage({on:(name,fn)=>{handlers[name]=fn;}},result,"ranking-390");
    clean();handlers.pageerror(new Error("broken fixture"));expect(()=>clean()).toThrow(/page errors/);
    expect(result.errors).toEqual(["[ranking-390] broken fixture"]);
  });
});
