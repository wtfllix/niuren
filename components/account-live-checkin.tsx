"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { BookOpen } from "lucide-react";

const endpoint = "/api/account/live-checkin-token";

export function AccountLiveCheckin({ userId }: { userId: string }) {
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let active = true;
    void fetch(endpoint, { cache: "no-store" }).then(async (response) => {
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "读取直播联动状态失败。");
      if (active) setConfigured(data.configured);
    }).catch((cause) => { if (active) setError(cause instanceof Error ? cause.message : "读取直播联动状态失败。"); });
    return () => { active = false; };
  }, [userId]);

  async function change(method: "POST" | "DELETE") {
    setBusy(true);
    setError("");
    setCopied(false);
    try {
      const response = await fetch(endpoint, { method });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "直播联动操作失败。");
      setConfigured(method === "POST");
      setToken(method === "POST" ? data.token : null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "直播联动操作失败。");
    } finally { setBusy(false); }
  }

  return <section className="account-live-checkin" aria-labelledby="account-live-checkin-title">
    <header className="account-live-checkin-header">
      <h3 id="account-live-checkin-title">直播间自动打卡</h3>
      <Link className="account-live-checkin-guide-link" href="/account/live-checkin-guide" target="_blank" rel="noopener noreferrer">
        <BookOpen size={15} aria-hidden="true" />使用指南<span className="sr-only">（在新标签页打开）</span>
      </Link>
    </header>
    <p>绑定后，安装三千牛棚直播助手的用户进入指定虎牙直播间时，可以自动完成当日打卡。</p>
    <p>目标直播间：<a href="https://www.huya.com/116864" target="_blank" rel="noopener noreferrer">https://www.huya.com/116864</a></p>
    {configured === null ? <p role="status">正在读取联动状态…</p> : <>
      <strong>{configured ? "直播联动：已启用" : "尚未启用"}</strong>
      {token && <div className="account-live-token" role="status">
        <strong>直播联动码已生成</strong>
        <code>{token}</code>
        <p>请复制并妥善保存。出于安全原因，关闭后将无法再次查看完整联动码。</p>
        <div className="account-actions">
          <button type="button" onClick={() => void navigator.clipboard.writeText(token).then(() => setCopied(true)).catch(() => setError("复制失败，请手动复制联动码。"))}>{copied ? "已复制" : "复制联动码"}</button>
          <button type="button" className="account-secondary" onClick={() => setToken(null)}>关闭</button>
        </div>
      </div>}
      <div className="account-actions">
        {configured ? <>
          <button type="button" disabled={busy} onClick={() => { if (window.confirm("重新生成后，旧联动码会立即失效。确定重新生成？")) void change("POST"); }}>重新生成</button>
          <button type="button" className="account-secondary" disabled={busy} onClick={() => { if (window.confirm("确定解除直播联动？当前联动码会立即失效。")) void change("DELETE"); }}>解除绑定</button>
        </> : <button type="button" disabled={busy} onClick={() => void change("POST")}>生成直播联动码</button>}
      </div>
    </>}
    {error && <p className="account-error" role="alert">{error}</p>}
  </section>;
}
