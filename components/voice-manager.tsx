"use client";
import { useEffect,useState } from "react";
type Data={
  sessions:{code:string;type:string;status:string;member_count:number;name:string;created_at:string;empty_since:string|null}[];
  fixed:{code:string;type:string;owner_user_id:string|null;owner_name:string|null;public_number:number|null;created_at:string;last_used_at:string|null}[];
  reserved:{code:string;owner_user_id:string|null;owner_name:string|null;public_number:number|null}[];
  audit:{actor:string;action:string;code:string;target_user_id:string|null;created_at:string}[];
};
const time=(s:string|null)=>s?new Date(s).toLocaleString("zh-CN",{hour12:false}):"—";
export function VoiceManager() {
  const [data,setData]=useState<Data|null>(null);
  const [tab,setTab]=useState<"sessions"|"fixed"|"reserved">("sessions");
  const [code,setCode]=useState("");
  const [assign,setAssign]=useState<string|null>(null);
  const [user,setUser]=useState("");
  const [replace,setReplace]=useState(false);
  const [force,setForce]=useState<string|null>(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  async function refresh() {
    const r=await fetch("/api/manage/voice",{cache:"no-store"});const d=await r.json();
    if(!r.ok)throw new Error(d.error||"读取失败。");return d as Data;
  }
  useEffect(()=>{void refresh().then(setData).catch(e=>setError(e.message));},[]);
  async function run(body:unknown) {
    if(busy)return;
    setBusy(true);setError("");
    try {
      const r=await fetch("/api/manage/voice",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
      const d=await r.json();if(!r.ok)throw new Error(d.error||"操作失败。");
      setAssign(null);setForce(null);setReplace(false);setUser("");setData(await refresh());
    } catch(e){setError(e instanceof Error?e.message:"操作失败。");}
    finally{setBusy(false);}
  }
  return <section className="voice-manager">
    <div className="voice-manager-tabs" role="tablist" aria-label="牛棚管理">
      {([["sessions","当前语音"],["fixed","固定号码"],["reserved","特殊号码"]] as const).map(([key,label])=>
        <button key={key} role="tab" aria-selected={tab===key} onClick={()=>setTab(key)}>{label}</button>)}
      <button className="voice-manager-refresh" disabled={busy} onClick={()=>void refresh().then(setData).catch(e=>setError(e.message))}>刷新</button>
    </div>
    {error&&<p className="voice-error" role="alert">{error}</p>}
    {!data?<p>正在读取…</p>:<>
      {tab==="sessions"&&<div className="voice-manager-table"><table><thead><tr>
        {["号码","类型","状态","人数","创建时间","空房开始","操作"].map(h=><th key={h}>{h}</th>)}
      </tr></thead><tbody>{data.sessions.map(s=><tr key={s.code}><td><strong>{s.code}</strong></td><td>{s.type==="TEMPORARY"?"临时":"固定"}</td><td>{s.status}</td><td>{s.member_count}</td><td>{time(s.created_at)}</td><td>{time(s.empty_since)}</td><td><button disabled={busy} onClick={()=>setForce(s.code)}>强制关闭</button></td></tr>)}</tbody></table>{!data.sessions.length&&<p>当前没有正在运行的牛棚。</p>}</div>}
      {tab==="fixed"&&<div className="voice-manager-table"><table><thead><tr>{["号码","归属","领取时间","最近使用"].map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>
        {data.fixed.map(c=><tr key={c.code}><td><strong>{c.code}</strong></td><td>{c.owner_name||"账号已注销"}{c.public_number&&<small> NIU {c.public_number}</small>}</td><td>{time(c.created_at)}</td><td>{time(c.last_used_at)}</td></tr>)}
      </tbody></table>{!data.fixed.length&&<p>还没有被领取的固定号码。</p>}</div>}
      {tab==="reserved"&&<>
        <form className="voice-manager-form" onSubmit={e=>{e.preventDefault();void run({action:"reserve",code});}}>
          <label>添加预留号码<input inputMode="numeric" pattern="[1-9][0-9]{2}" maxLength={3} value={code} required onChange={e=>setCode(e.target.value.replace(/\D/g,""))}/></label>
          <button disabled={busy}>添加预留</button>
        </form>
        <div className="voice-manager-table"><table><thead><tr>{["号码","当前归属","操作"].map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>
          {data.reserved.map(c=><tr key={c.code}><td><strong>{c.code}</strong></td><td>{c.owner_name?c.owner_name+" · NIU "+c.public_number:"未分配"}</td><td>
            <button disabled={busy || !!c.owner_user_id} onClick={()=>{setAssign(c.code);setReplace(false);}}>分配给用户</button>
            <button disabled={busy} onClick={()=>void run({action:"unreserve",code:c.code})}>取消预留</button>
          </td></tr>)}
        </tbody></table>{!data.reserved.length&&<p>暂无特殊预留号码。</p>}</div>
        {assign&&<form className="voice-manager-form" onSubmit={e=>{e.preventDefault();void run({action:"assign",code:assign,userRef:user,replace});}}>
          <h3>分配 {assign}</h3><label>用户 NIU ID / 账号 ID<input required maxLength={64} value={user} onChange={e=>setUser(e.target.value)}/></label>
          <label className="voice-manager-checkbox"><input type="checkbox" checked={replace} onChange={e=>setReplace(e.target.checked)}/>将该用户原固定号替换为 {assign}</label>
          <p>替换会结束原号码当前的语音活动，并记录操作日志。</p>
          <button disabled={busy}>确认分配</button><button type="button" onClick={()=>setAssign(null)}>取消</button>
        </form>}
      </>}
      {force&&<div className="voice-manager-form" role="alert"><p>确认强制关闭 {force} 的当前语音？固定号码归属会保留。</p>
        <button disabled={busy} onClick={()=>void run({action:"force-close",code:force})}>确认强制关闭</button><button disabled={busy} onClick={()=>setForce(null)}>取消</button></div>}
      <details className="voice-manager-audit"><summary>最近管理操作</summary><ul>{data.audit.map((a,i)=><li key={i}>{time(a.created_at)} · {a.actor} · {a.action} · {a.code}</li>)}</ul></details>
    </>}
  </section>;
}
