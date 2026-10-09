"use client";
import { useEffect,useRef,useState } from "react";
import type { VoiceHandoff } from "@/lib/voice/handoff";

export function VoiceClientHandoff({code,target,onBack}:{code:string;target:VoiceHandoff;onBack:()=>void}) {
  const [attempted,setAttempted]=useState(false);
  const [copyState,setCopyState]=useState("");
  const heading=useRef<HTMLHeadingElement>(null);
  useEffect(()=>{heading.current?.focus();},[]);
  async function copyInvite() {
    try {await navigator.clipboard.writeText(target.inviteUrl);setCopyState("邀请链接已复制");}
    catch {setCopyState("未能自动复制，请选中下方链接复制。");}
  }
  return <section className="voice-entry voice-workspace voice-handoff" aria-label="进入语音">
    <h2 tabIndex={-1} ref={heading}>牛棚 {code} 已准备好</h2>
    <p className="voice-soft">请使用已安装并登录的 KOOK 客户端接受邀请。</p>
    <p className="voice-soft">房间在 KOOK 内可见。普通成员请通过此邀请进入，直接点击频道列表无法连接。</p>
    <a className="voice-primary" href={target.clientUrl} onClick={()=>setAttempted(true)}>
      打开 KOOK 客户端<span aria-hidden="true">↗</span>
    </a>
    <p className="voice-soft">Chrome 询问是否打开 KOOK 时，请选择允许。网站无法确认客户端是否已打开。</p>
    {attempted && <p className="voice-invitation" role="status">没有打开？请先启动或更新 KOOK，再点击上面的按钮；也可以复制下方邀请链接，在客户端的「加入服务器」入口粘贴。</p>}
    <div className="voice-secondary-row">
      <button onClick={()=>void copyInvite()}>复制客户端邀请链接</button>
      <a href="https://www.kookapp.cn/" target="_blank" rel="noopener noreferrer">下载 / 更新 KOOK</a>
    </div>
    {copyState && <p className="voice-soft" role="status">{copyState}</p>}
    <details className="voice-handoff-help"><summary>备用邀请链接 / 网页端</summary>
      <label>邀请链接<input readOnly value={target.inviteUrl} onFocus={e=>e.currentTarget.select()} /></label>
      <a href={target.inviteUrl} target="_blank" rel="noopener noreferrer">打开官方邀请页</a>
      <p>部分账号无法在 KOOK 网页端使用语音。如果提示账号暂无法使用，请回到此处打开最新版本客户端。</p>
    </details>
    <button className="voice-fixed-entry" onClick={onBack}>返回牛棚语音</button>
  </section>;
}
