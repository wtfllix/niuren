"use client";

import Image from "next/image";
import Link from "next/link";
import { UserRound } from "lucide-react";
import { AccountHonorIcon } from "@/components/account-honor-art";
import { displayedBroadcastSeconds, type CompanionView } from "@/lib/companion/browser-client";
import { companionStatus, formatCompanionBroadcast, type CompanionMood } from "./companion-presentation";

export function CompanionProfile({ view, now, retry, mood }: { view: CompanionView; now: number; retry: () => void; mood: CompanionMood }) {
  if (!view.user) return null;
  const seconds = displayedBroadcastSeconds(view, now || view.confirmedAt || 0);
  const duration = view.broadcast ? formatCompanionBroadcast(seconds) : mood === "offline" ? "等待下一场直播" : "正在同步本场陪伴";
  const status = <><span aria-hidden="true">{mood === "live" ? "●" : mood === "offline" || mood === "reconnecting" ? "○" : ""}</span>{companionStatus[mood]}</>;
  return <section className="companion-profile companion-card" aria-label="我的陪伴">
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
        <span className="companion-user-caption" data-testid="broadcast-duration" title={duration}>{duration}</span>
      </div>
    </div>
    {view.earnedPoints > 0 && <span className="companion-point-gain" role="status">+{view.earnedPoints} 陪伴积分</span>}
  </section>;
}
