import { chromium } from "playwright";
import { mkdir,readFile } from "node:fs/promises";
const base=process.env.VOICE_UI_URL ?? "http://127.0.0.1:4185";
if(!["127.0.0.1","localhost"].includes(new URL(base).hostname))throw new Error("UI smoke is localhost-only");
const browser=await chromium.launch({headless:true});
const context=await browser.newContext({viewport:{width:1440,height:1000},permissions:["clipboard-read","clipboard-write"]});
// Optional QA-only font for Linux hosts without CJK fonts; never changes product CSS.
if(process.env.VOICE_QA_FONT){
  const font=(await readFile(process.env.VOICE_QA_FONT)).toString("base64");
  await context.addInitScript(({font})=>{
    const face=new FontFace("VoiceQA",`url(data:font/otf;base64,${font})`);
    document.fonts.add(face);void face.load();
    addEventListener("DOMContentLoaded",()=>{
      const style=document.createElement("style");style.textContent="body,button,input{font-family:VoiceQA,sans-serif !important}";
      document.head.append(style);
    },{once:true});
  },{font});
}
const page=await context.newPage();
const assert=(value,message)=>{if(!value)throw new Error(message);};
const checks={};
await mkdir("artifacts/voice",{recursive:true});
async function post(path,body){
  const r=await context.request.post(base+path,{data:body,headers:{Origin:base}});
  const d=await r.json();if(!r.ok())throw new Error(d.error ?? "API failed");return d;
}
try{
  await page.goto(base+"/kook",{waitUntil:"networkidle"});
  await page.getByRole("button",{name:"＋ 创建临时牛棚",exact:true}).waitFor();
  await page.screenshot({path:"artifacts/voice/desktop-entry.png",fullPage:true});
  await page.setViewportSize({width:390,height:844});
  await page.screenshot({path:"artifacts/voice/mobile-entry.png",fullPage:true});
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),"Mobile layout overflows");
  checks.mobile_layout=true;
  await page.setViewportSize({width:1440,height:1000});
  const createdResponse=page.waitForResponse(r=>r.url().endsWith("/api/voice")&&r.request().method()==="POST");
  await page.getByRole("button",{name:"＋ 创建临时牛棚",exact:true}).click();
  const created=await (await createdResponse).json();
  if(!created.room)throw new Error(created.error ?? "Creation failed");
  const code=created.room.code;
  await page.getByRole("heading",{name:"牛棚已创建",exact:true}).waitFor();
  assert(await page.locator("[role=dialog]").count()===0,"Anonymous creation triggered login");
  assert(!await page.evaluate(()=>document.cookie.includes("niuren_voice_manage")),"HttpOnly capability visible to JavaScript");
  checks.anonymous_no_login_wall=true;checks.manage_cookie_httponly=true;
  await page.getByRole("button",{name:"复制邀请话术",exact:true}).click();
  await page.getByRole("button",{name:"已复制",exact:true}).waitFor();
  const copied=await page.evaluate(()=>navigator.clipboard.readText());
  assert(copied.includes("输入 "+code)&&!copied.includes("https://kook"),"Share text exposes provider URL");
  checks.share_text=true;
  await page.getByRole("button",{name:"房间设置",exact:true}).click();
  await page.getByLabel("牛棚名称",{exact:true}).fill("网站语音测试");
  await page.getByLabel("人数上限",{exact:true}).fill("6");
  await page.getByRole("button",{name:"保存设置",exact:true}).click();
  await page.getByText("🐮 网站语音测试 · 0 / 6 人",{exact:true}).waitFor();
  checks.owner_settings=true;
  await page.screenshot({path:"artifacts/voice/desktop-created.png",fullPage:true});
  await page.getByRole("button",{name:"关闭牛棚",exact:true}).click();
  await page.getByRole("button",{name:"确认关闭",exact:true}).click();
  await page.getByRole("button",{name:"＋ 创建临时牛棚",exact:true}).waitFor();
  checks.owner_close=true;
  const concurrent=await browser.newContext();
  try{
    await concurrent.request.get(base+"/api/voice"); // Establish the existing signed browser identity first.
    const responses=await Promise.all([1,2].map(()=>concurrent.request.post(base+"/api/voice",{
      data:{action:"create-temporary"},headers:{Origin:base},
    })));
    assert(responses.map(r=>r.status()).sort().join(",")==="201,409","Concurrent first creates did not produce one winner");
    const winner=await responses.find(r=>r.status()===201).json();
    const closed=await concurrent.request.post(base+"/api/voice/"+winner.room.code,{
      data:{action:"close"},headers:{Origin:base},
    });
    assert(closed.ok(),"Losing concurrent response overwrote the winner's management cookie");
    checks.concurrent_management_cookie=true;
  }finally{await concurrent.close();}
  // Actual existing better-auth OTP endpoints, with local-only development OTP.
  const email="voice-ui-"+Date.now()+"@example.test";
  const adminState=await (await context.request.get(base+"/api/manage/voice")).json();
  const occupied=new Set([...adminState.sessions,...adminState.fixed,...adminState.reserved].map(r=>r.code));
  const free=Array.from({length:900},(_,i)=>String(i+100)).filter(code=>!occupied.has(code));
  const fixedCode=process.env.VOICE_UI_FIXED_CODE??(occupied.has("527")?free[0]:"527");
  occupied.add(fixedCode);
  const reservedCode=process.env.VOICE_UI_RESERVED_CODE??(occupied.has("666")?free.find(c=>!occupied.has(c)):"666");
  assert(fixedCode&&reservedCode&&fixedCode!==reservedCode,"Not enough available test numbers");
  await post("/api/auth/email-otp/send-verification-otp",{email,type:"sign-in"});
  await post("/api/auth/sign-in/email-otp",{email,otp:"123456"});
  await page.goto(base+"/kook",{waitUntil:"networkidle"});
  await page.getByRole("button",{name:"领取固定牛棚号",exact:false}).click();
  await page.locator("#voice-claim-0").fill(fixedCode[0]);
  await page.locator("#voice-claim-1").fill(fixedCode[1]);
  await page.locator("#voice-claim-2").fill(fixedCode[2]);
  await page.getByRole("button",{name:"检查这个号码",exact:true}).click();
  await page.getByRole("button",{name:"确认领取 "+fixedCode,exact:true}).click();
  await page.getByRole("heading",{name:"我的牛棚",exact:true}).waitFor();
  checks.login_and_fixed_claim=true;
  await page.screenshot({path:"artifacts/voice/desktop-fixed.png",fullPage:true});
  const me=await (await context.request.get(base+"/api/account")).json();
  assert(me.user?.publicNumber,"Website account profile missing");
  await page.goto(base+"/manage/voice",{waitUntil:"networkidle"});
  await page.getByRole("tab",{name:"特殊号码",exact:true}).click();
  await page.getByLabel("添加预留号码",{exact:true}).fill(reservedCode);
  await page.getByRole("button",{name:"添加预留",exact:true}).click();
  const row=page.getByRole("row").filter({has:page.getByText(reservedCode,{exact:true})});
  await row.getByRole("button",{name:"分配给用户",exact:true}).click();
  await page.getByLabel("用户 NIU ID / 账号 ID",{exact:true}).fill(String(me.user.publicNumber));
  await page.getByRole("button",{name:"确认分配",exact:true}).click();
  await page.getByRole("alert").filter({hasText:"明确选择替换"}).waitFor();
  checks.admin_explicit_replacement_guard=true;
  await page.getByLabel("将该用户原固定号替换为 "+reservedCode,{exact:true}).check();
  await page.getByRole("button",{name:"确认分配",exact:true}).click();
  await page.getByRole("heading",{name:"分配 "+reservedCode,exact:true}).waitFor({state:"hidden"});
  await page.screenshot({path:"artifacts/voice/admin-reserved.png",fullPage:true});
  checks.admin_assignment=true;
  await page.goto(base+"/kook",{waitUntil:"networkidle"});
  await page.getByText(reservedCode,{exact:true}).waitFor();
  checks.assigned_reserved_is_personal_fixed=true;
  const joins=await Promise.all(Array.from({length:10},()=>context.request.get(base+"/kook/join/"+reservedCode,{maxRedirects:0})));
  assert(joins.every(r=>r.status()===303),"Concurrent fixed-number join failed");
  const locations=joins.map(r=>r.headers().location);
  assert(new Set(locations).size===1&&locations[0]?.startsWith("https://kook."),"Fixed startup returned different or invalid Invites");
  checks.fixed_concurrent_start=true;
  await post("/api/voice/"+reservedCode,{action:"close"});
  const afterClose=await (await context.request.get(base+"/api/voice")).json();
  assert(afterClose.fixed?.code===reservedCode&&!afterClose.fixed.active,"Closing fixed session released its number");
  checks.fixed_close_keeps_number=true;
  console.log(JSON.stringify({checks,screenshots:"artifacts/voice"},null,2));
}catch(error){
  console.log(JSON.stringify({checks,error:error.message}));
  await page.screenshot({path:"artifacts/voice/ui-failure.png",fullPage:true}).catch(()=>{});
  process.exitCode=1;
}finally{await context.close();await browser.close();}
