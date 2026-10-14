"use client";

import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import { ShoppingBag, UserRound } from "lucide-react";
import { AccountHonorIcon } from "@/components/account-honor-art";
import { displayedBroadcastSeconds, type CompanionView } from "@/lib/companion/browser-client";
import { companionStatus, formatCompanionBroadcast, type CompanionMood } from "./companion-presentation";
import { CompanionThemeToggle } from "./companion-theme-scope";
import { CompanionToastViewport } from "./companion-toast";

export function CompanionProfile({ view, now, retry, mood, onOpenStore }: { view: CompanionView; now: number; retry: () => void; mood: CompanionMood; onOpenStore?: () => void }) {
  if (!view.user) return null;
  const seconds = displayedBroadcastSeconds(view, now || view.confirmedAt || 0);
  const duration = view.broadcast ? formatCompanionBroadcast(seconds) : mood === "offline" ? "等待下一场直播" : "正在同步本场陪伴";
  const status = <><span aria-hidden="true">{mood === "live" ? "●" : mood === "offline" || mood === "reconnecting" ? "○" : ""}</span>{companionStatus[mood]}</>;
  return <section className="companion-profile companion-card" aria-label="我的陪伴">
    <div className="companion-profile-actions" role="group" aria-label="陪伴操作">
      {onOpenStore && <button type="button" className="companion-store-entry" aria-label="公仔商店" title="公仔商店" onClick={onOpenStore}><ShoppingBag size={16} strokeWidth={1.7} aria-hidden="true" /></button>}
      <CompanionThemeToggle />
    </div>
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
            : mood !== "unknown" && <span className={`companion-status is-${mood}`} role="status">{status}</span>}
        </div>
        <span className="companion-user-caption" data-testid="broadcast-duration" title={duration}>{duration}</span>
      </div>
    </div>
    <CompanionPoints key={view.user.id} points={view.stats?.availablePoints ?? null} totalEarned={view.stats?.lifetimeEarnedPoints ?? null} />
    <CompanionToastViewport />
  </section>;
}

/** Presentation only: compare authoritative totals, never calculate or award points. */
function CompanionPoints({ points, totalEarned }: { points: number | null; totalEarned: number | null }) {
  const [feedback, setFeedback] = useState({ totalEarned, delta: 0, sequence: 0 });
  // Adjust only when the server total changes. Initial loading/account switching
  // establishes a baseline; repeated snapshots never replay the same reward.
  if (feedback.totalEarned !== totalEarned) {
    const delta = totalEarned !== null && feedback.totalEarned !== null ? Math.max(0, totalEarned - feedback.totalEarned) : 0;
    setFeedback({ totalEarned, delta, sequence: feedback.sequence + 1 });
  }
  function finishGain() {
    setFeedback((current) => current.sequence === feedback.sequence ? { ...current, delta: 0 } : current);
  }
  return <div className="companion-points">
    <span className="companion-points-label">陪伴积分</span>
    <span className="companion-point-value">
      <strong key={`value-${feedback.sequence}`} className={`companion-point-number${feedback.delta > 0 ? " is-increasing" : ""}`} data-testid="available-points">{points ?? "—"}</strong>
      {feedback.delta > 0 && <span key={`gain-${feedback.sequence}`} className="companion-point-gain" role="status" onAnimationEnd={finishGain}>+{feedback.delta}</span>}
    </span>
  </div>;
}
