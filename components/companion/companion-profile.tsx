"use client";

import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import { LogIn, UserRound } from "lucide-react";
import { AccountLoginDialog } from "@/components/account-controls";
import { AccountHonorIcon } from "@/components/account-honor-art";
import { displayedTodaySeconds, type CompanionView } from "@/lib/companion/browser-client";
import { companionStatus, formatCompanionToday, type CompanionMood } from "./companion-presentation";

export function CompanionProfile({ view, now, retry, mood }: { view: CompanionView; now: number; retry: () => void; mood: CompanionMood }) {
  const [loginOpen, setLoginOpen] = useState(false);
  const seconds = displayedTodaySeconds(view, now || view.confirmedAt || 0);
  const today = formatCompanionToday(seconds);
  const status = <><span aria-hidden="true">{mood === "live" ? "●" : mood === "offline" || mood === "reconnecting" ? "○" : ""}</span>{companionStatus[mood]}</>;
  return <section className="companion-profile companion-card" aria-label="我的陪伴">
    {view.loading ? <p className="companion-profile-loading">正在准备陪伴信息…</p> : view.user ? <>
      <div className="companion-identity">
        <Link className="companion-avatar" href="/account" aria-label="打开我的账号">
          {view.user.avatarUrl ? <Image src={view.user.avatarUrl} alt={`${view.user.name}的头像`} width={36} height={36} unoptimized /> : <UserRound size={20} aria-label="默认头像" />}
        </Link>
        <div className="companion-user-copy">
          <div className="companion-identity-heading">
            <div className="companion-display-name"><strong title={view.user.name}>{view.user.name || "牛棚的小牛崽"}</strong>
              {view.user.honor && <span className="companion-honor" title={view.user.honor.label} aria-label={view.user.honor.label}><AccountHonorIcon honor={{ id: view.user.honor.id, imageUrl: view.user.honor.imageUrl ?? undefined }} /></span>}
            </div>
            {view.message || view.needsRecovery ? <button type="button" className="companion-status is-reconnecting" aria-label="重新连接陪伴" title={view.message} onClick={retry}>{status}</button>
              : <span className={`companion-status is-${mood}`} role="status">{status}</span>}
          </div>
          <span className="companion-user-caption" data-testid="today-duration" title={today}>{today}</span>
        </div>
      </div>
    </> : <div className="companion-guest">
      <span className="companion-guest-icon" aria-hidden="true">🐮</span>
      <div><strong>一起待着，也想记住</strong><p>登录后记录陪伴时长<br />并积累陪伴积分</p></div>
      <button type="button" className="companion-login" onClick={() => setLoginOpen(true)}><LogIn size={13} />登录</button>
    </div>}
    {view.message && !view.user && <div className="companion-connection-note" role="status"><span>{view.message}</span><button type="button" onClick={retry}>{view.needsRecovery ? "重新连接" : "重试"}</button></div>}
    {view.earnedPoints > 0 && <span className="companion-point-gain" role="status">+{view.earnedPoints} 陪伴积分</span>}
    {loginOpen && <AccountLoginDialog returnTo="/companion" onClose={() => setLoginOpen(false)} />}
  </section>;
}
