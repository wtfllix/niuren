"use client";
import { useEffect,useRef,useState } from "react";
import Link from "next/link";
import { AccountLoginDialog } from "@/components/account-controls";
import type { PublicVoiceRoom } from "@/lib/voice/types";
import { VOICE_PATH } from "@/lib/voice/paths";
import type { VoiceHandoff } from "@/lib/voice/handoff";
import { VoiceClientHandoff } from "@/components/voice-client-handoff";
import { VOICE_MIN_CAPACITY,VOICE_MAX_CAPACITY } from "@/lib/voice/capacity";

type State={enabled:boolean;loggedIn:boolean;fixed:PublicVoiceRoom|null;temporary:PublicVoiceRoom|null;testing?:boolean};
async function api<T>(path:string,body?:unknown):Promise<T> {
  const response=await fetch(path,{method:body?"POST":"GET",headers:{Accept:"application/json",...(body?{"Content-Type":"application/json"}:{})},
    body:body?JSON.stringify(body):undefined,cache:"no-store"});
  const data=await response.json().catch(()=>{throw new Error("暂时无法连接牛棚语音，请稍后再试。");});
  if (!response.ok) throw new Error(data.error || "牛棚语音暂时不可用。");
  return data;
}
function NumberInput({value,onChange,prefix,disabled=false}:{value:string;onChange:(v:string)=>void;prefix:string;disabled?:boolean}) {
  const refs=useRef<(HTMLInputElement|null)[]>([]);
  const digits=value.padEnd(3," ");
  return <div className="voice-digits" role="group" aria-label="三位牛棚号">{[0,1,2].map(i=>
    <input key={i} id={prefix+"-"+i} ref={el=>{refs.current[i]=el;}} aria-label={"牛棚号第 "+(i+1)+" 位"}
      inputMode="numeric" autoComplete="off" maxLength={1} placeholder="_" disabled={disabled}
      value={digits[i].trim()} onFocus={e=>e.currentTarget.select()}
      onPaste={e=>{
        const pasted=e.clipboardData.getData("text").replace(/\D/g,"").slice(0,3);
        if (pasted) {e.preventDefault();onChange(pasted);refs.current[Math.min(pasted.length,2)]?.focus();}
      }}
      onKeyDown={e=>{if (e.key==="Backspace" && !digits[i].trim() && i>0) refs.current[i-1]?.focus();}}
      onChange={e=>{
        const next=digits.split("");next[i]=e.target.value.replace(/\D/g,"").slice(-1) || " ";
        onChange(next.join("").trimEnd());
        if (next[i]!==" " && i<2) refs.current[i+1]?.focus();
      }}/> )}</div>;
}
function OwnedRoom({room,temporary,busy,run,join}:{room:PublicVoiceRoom;temporary:boolean;busy:boolean;
  run:(fn:()=>Promise<void>)=>void;join:(code:string)=>void}) {
  const [confirm,setConfirm]=useState(false);
  const [settings,setSettings]=useState(false);
  const [name,setName]=useState(room.name);
  const [limit,setLimit]=useState(Math.min(VOICE_MAX_CAPACITY,Math.max(VOICE_MIN_CAPACITY,room.limit)));
  const [copied,setCopied]=useState(false);
  const invitation="我开好语音了，去三千牛棚「牛棚语音」输入 "+room.code+" 就可以加入。";
  return <section className="voice-owned" aria-label={temporary?"我的临时牛棚":"我的固定牛棚"}>
    <div className="voice-owned-heading"><span>🐮</span><div><small>{temporary?"临时牛棚":"固定牛棚"}</small>
      <h2>{temporary?(room.active?"牛棚已创建":"牛棚正在处理"):"我的牛棚"}</h2></div></div>
    <strong className="voice-room-number">{room.code}</strong>
    <p className="voice-soft">开放语音房 · KOOK 服务器成员可直接加入</p>
    <p className="voice-room-meta">{room.active ? room.name+" · "+room.members+" / "+room.limit+" 人" : temporary?"稍后再刷新查看":"号码一直为你保留，进入时开启语音"}</p>
    <button className="voice-primary" disabled={busy || temporary&&!room.active} onClick={()=>join(room.code)}>
      {temporary?"进入语音":"开启 / 进入我的牛棚"}<span aria-hidden="true">↗</span>
    </button>
    <p className="voice-invitation">{invitation}</p>
    <div className="voice-secondary-row">
      <button disabled={busy} onClick={()=>run(async()=>{await navigator.clipboard.writeText(invitation);setCopied(true);})}>{copied?"已复制":"复制邀请话术"}</button>
      {room.active && <button disabled={busy} onClick={()=>setSettings(!settings)}>房间设置</button>}
      {room.active && <button className="voice-danger-link" disabled={busy} onClick={()=>setConfirm(true)}>关闭牛棚</button>}
    </div>
    {settings && <form className="voice-settings" onSubmit={e=>{e.preventDefault();run(async()=>{
      await api("/api/voice/"+room.code,{action:"update",name,limit});setSettings(false);
    });}}>
      <label>牛棚名称<input value={name} maxLength={40} required onChange={e=>setName(e.target.value)} /></label>
      <label>人数上限（2–12 人）<select value={limit} required onChange={e=>setLimit(Number(e.target.value))}>
        {Array.from({length:VOICE_MAX_CAPACITY-VOICE_MIN_CAPACITY+1},(_,i)=>i+VOICE_MIN_CAPACITY).map(n=><option key={n} value={n}>{n} 人</option>)}
      </select></label>
      <button disabled={busy} type="submit">保存设置</button>
    </form>}
    {confirm && <div className="voice-confirm" role="alert">
      <p>确定结束当前语音？{temporary?"临时号码也会释放。":"你的固定号码会保留。"}</p>
      <button className="voice-danger" disabled={busy} onClick={()=>run(async()=>{await api("/api/voice/"+room.code,{action:"close"});setConfirm(false);})}>确认关闭</button>
      <button disabled={busy} onClick={()=>setConfirm(false)}>取消</button>
    </div>}
  </section>;
}
export function VoiceRoom({initialCode="",initialError=""}:{initialCode?:string;initialError?:string}) {
  const [state,setState]=useState<State|null>(null);
  const [code,setCode]=useState(initialCode);
  const [claimCode,setClaimCode]=useState("");
  const [claimOpen,setClaimOpen]=useState(false);
  const [checked,setChecked]=useState<string|null>(null);
  const [login,setLogin]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState(initialError);
  const [accessCode,setAccessCode]=useState("");
  const [handoff,setHandoff]=useState<{code:string;target:VoiceHandoff}|null>(null);
  const refresh=()=>api<State>("/api/voice").then(setState);
  useEffect(()=>{let current=true;api<State>("/api/voice").then(s=>{if(current)setState(s);}).catch(e=>{if(current)setError(e.message);});return()=>{current=false;};},[]);
  function run(fn:()=>Promise<void>) {
    if (busy) return;
    setBusy(true);setError("");
    void fn().then(refresh).catch(e=>setError(e instanceof Error?e.message:"操作未完成，请重试。")).finally(()=>setBusy(false));
  }
  function join(target:string) {
    if (!/^[1-9]\d{2}$/.test(target)) {setError("请输入 100–999 的牛棚号。");return;}
    run(async()=>{
      const result=await api<{joinPath:string}>("/api/voice/query",{code:target});
      const targetInvite=await api<VoiceHandoff>(result.joinPath);
      setHandoff({code:target,target:targetInvite});
    });
  }
  const available=!!state?.enabled;
  return <div className="voice-page shell">
    <header className="voice-heading"><span className="voice-mark" aria-hidden="true">🐮</span><p>三千牛棚 · 和朋友会合</p>
      <h1>牛棚语音</h1><span>一个号码，就能聚在一起。</span></header>
    {handoff ? <VoiceClientHandoff key={handoff.code+handoff.target.inviteUrl} code={handoff.code} target={handoff.target} onBack={()=>setHandoff(null)} /> : state?.testing ? <section className="voice-entry voice-workspace">
      <h2>邀请测试</h2><p className="voice-soft">输入测试口令后，就可以创建牛棚、邀请朋友一起试用。</p>
      <form className="voice-settings" onSubmit={e=>{e.preventDefault();run(async()=>{
        await api("/api/voice/test-access",{accessCode});setAccessCode("");
      });}}>
        <label>测试口令<input type="password" autoComplete="current-password" required maxLength={256} value={accessCode} onChange={e=>setAccessCode(e.target.value)}/></label>
        <button className="voice-primary" disabled={busy} type="submit">进入测试</button>
      </form>
    </section> : <div className={"voice-workspace"+(state?.fixed || state?.temporary?" has-room":"")}>
      {(state?.fixed || state?.temporary) && <div className="voice-your-rooms">
        {state.fixed && <OwnedRoom room={state.fixed} temporary={false} busy={busy} run={run} join={join} />}
        {state.temporary && <OwnedRoom room={state.temporary} temporary busy={busy} run={run} join={join} />}
      </div>}
      <section className="voice-entry">
        <small>{state?.fixed || state?.temporary?"加入其他牛棚":"输入朋友的牛棚号"}</small>
        <form onSubmit={e=>{e.preventDefault();join(code);}}>
          <NumberInput value={code} onChange={setCode} prefix="voice-join" disabled={busy || !available}/>
          <button className="voice-primary" disabled={busy || !available} type="submit">{busy?"正在准备…":"进入牛棚"}<span aria-hidden="true">→</span></button>
        </form>
        {!state?.temporary && <button className={state?.fixed?"voice-create-subtle":"voice-create"} disabled={busy || !available} onClick={()=>run(async()=>{
          await api("/api/voice",{action:"create-temporary"});
        })}>＋ 创建临时牛棚</button>}
        <p className="voice-soft">创建临时牛棚无需登录三千牛棚账号。告诉朋友号码，就可以会合。</p>
        <p className="voice-soft">房间在 KOOK 内公开可见，服务器成员可以直接加入。</p>
        {!state?.fixed && <button className="voice-fixed-entry" disabled={busy || !available} onClick={()=>{
          if (!state?.loggedIn) setLogin(true);else setClaimOpen(!claimOpen);
        }}>领取固定牛棚号 <span aria-hidden="true">↗</span></button>}
        {claimOpen && <section className="voice-claim">
          <h2>留一个自己的号码</h2><p>登录账号可以领取一个固定牛棚号，无需审核。</p>
          <NumberInput value={claimCode} onChange={v=>{setClaimCode(v);setChecked(null);}} prefix="voice-claim" disabled={busy}/>
          {checked ? <button disabled={busy} onClick={()=>run(async()=>{
            await api("/api/voice/fixed",{action:"claim",code:checked});setClaimOpen(false);setChecked(null);
          })}>确认领取 {checked}</button>
            : <button disabled={busy} onClick={()=>run(async()=>{
              if (!/^[1-9]\d{2}$/.test(claimCode)) throw new Error("请输入 100–999 的牛棚号。");
              await api("/api/voice/fixed",{action:"check",code:claimCode});setChecked(claimCode);
            })}>检查这个号码</button>}
        </section>}
      </section>
    </div>}
    {error && <p className="voice-error" role="alert">{error}</p>}
    {state && !state.enabled && !state.testing && <p className="voice-soft voice-unavailable">牛棚语音暂未开放，请稍后再来。</p>}
    <footer className="voice-footnote"><span>进入前请安装并登录 KOOK；准备好牛棚后，点击「打开 KOOK 客户端」。</span>
      <span>这是开放语音房，KOOK 服务器成员可查看并直接加入。网站不提供房间列表。</span><Link href="/account">我的三千牛棚账号</Link></footer>
    {login && <AccountLoginDialog onClose={()=>setLogin(false)} returnTo={VOICE_PATH} />}
  </div>;
}
