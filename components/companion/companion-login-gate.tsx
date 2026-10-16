"use client";

import { useState } from "react";
import { LogIn } from "lucide-react";
import { AccountLoginDialog } from "@/components/account-controls";
import type { CompanionView } from "@/lib/companion/browser-client";
import { CompanionDesktopLauncher } from "./companion-desktop-launcher";

export function CompanionLoginGate({ view, retry }: { view: CompanionView; retry: () => void }) {
  const [loginOpen, setLoginOpen] = useState(false);
  return <div className="companion-access">
    <section className="companion-access-card companion-card" aria-label="登录直播伴侣">
      <span className="companion-access-icon" aria-hidden="true">🐮</span>
      {view.loading ? <p role="status">正在确认登录状态…</p> : <>
        <h2>登录后使用直播伴侣</h2>
        <p>登录牛棚账号，查看热门弹幕，<br />记录陪伴时光，积累积分。</p>
        <button type="button" className="companion-login" onClick={() => setLoginOpen(true)}><LogIn size={15} aria-hidden="true" />登录</button>
        <div className="companion-access-desktop"><CompanionDesktopLauncher /></div>
        {view.message && <div className="companion-connection-note" role="status"><span>{view.message}</span><button type="button" onClick={retry}>重试</button></div>}
      </>}
    </section>
    {loginOpen && <AccountLoginDialog returnTo="/companion" onClose={() => setLoginOpen(false)} />}
  </div>;
}
