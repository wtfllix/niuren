"use client";

import Image from "next/image";
import { CalendarDays, Medal, ShieldCheck, Users } from "lucide-react";
import { getHonorById } from "@/lib/account-honors";
import type { PredictionTeam } from "@/lib/shanghai-prediction-types";

export type ShanghaiEventScore = {
  groupScore: number;
  quarterfinalScore: number;
  semifinalScore: number;
  finalScore: number;
  totalScore: number;
  coinTier: "none" | "bronze" | "silver" | "gold" | "diamond";
};

function dateTime(value: string | null) {
  if (!value) return "等待公布";
  return new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(value));
}

function remainingTime(value: string | null, now: number) {
  if (!value) return "等待公布";
  const remaining = Math.max(0, new Date(value).getTime() - now);
  if (!remaining) return "预测已截止";
  const days = Math.floor(remaining / 86_400_000);
  const hours = Math.floor((remaining % 86_400_000) / 3_600_000);
  const minutes = Math.floor((remaining % 3_600_000) / 60_000);
  const seconds = Math.floor((remaining % 60_000) / 1_000);
  return days ? `${days} 天 ${hours} 小时 ${minutes} 分 ${seconds} 秒` : `${hours} 小时 ${minutes} 分 ${seconds} 秒`;
}

export function ShanghaiTeamMark({ team, size = 44, prominent = false }: { team: PredictionTeam; size?: number; prominent?: boolean }) {
  return <span className={`sh-team-mark${prominent ? " is-prominent" : ""}`} style={prominent ? undefined : { width: size, height: size }}>
    {team.logo ? <Image src={team.logo} alt="" width={size} height={size} /> : <strong>{team.shortName}</strong>}
  </span>;
}

export function ShanghaiPredictionHero({
  subtitle,
  predictionLockAt,
  effectiveNow,
  participantCount,
  progressLabel = "你的进度",
  progressValue,
  eventScore,
}: {
  subtitle: string;
  predictionLockAt: string | null;
  effectiveNow: number;
  participantCount: number;
  progressLabel?: string;
  progressValue: string;
  eventScore: ShanghaiEventScore | null;
}) {
  const coinHonor = eventScore?.coinTier && eventScore.coinTier !== "none"
    ? getHonorById(`shanghai_pickem_${eventScore.coinTier}`)
    : null;
  return <section className="sh-event-panel" aria-labelledby="sh-title">
    <div className={`sh-event-content${coinHonor?.imageUrl ? " has-coin" : ""}`}>
      <div className="sh-event-copy">
        <p>VALORANT CHAMPIONS SHANGHAI</p>
        <h1 id="sh-title">2026 上海冠军赛</h1>
        <strong>{subtitle}</strong>
      </div>
      <div className="sh-countdown"><span>距离预测截止</span><strong>{remainingTime(predictionLockAt, effectiveNow)}</strong></div>
      <aside className="sh-coin-guide" aria-label="竞猜硬币分数说明">
        <span>硬币门槛</span>
        <div><b><i className="is-bronze" />铜币<small>参与</small></b><b><i className="is-silver" />银币<small>10 分</small></b><b><i className="is-gold" />金币<small>18 分</small></b><b><i className="is-diamond" />钻石<small>27 分</small></b></div>
        <dl className="sh-stage-scores" aria-label="各阶段得分">
          <div><dt>小组赛</dt><dd>{eventScore?.groupScore ?? "--"}<small>/ 12</small></dd></div>
          <div><dt>八强</dt><dd>{eventScore?.quarterfinalScore ?? "--"}<small>/ 8</small></dd></div>
          <div><dt>半决赛</dt><dd>{eventScore?.semifinalScore ?? "--"}<small>/ 6</small></dd></div>
          <div><dt>决赛</dt><dd>{eventScore?.finalScore ?? "--"}<small>/ 4</small></dd></div>
        </dl>
      </aside>
      {coinHonor?.imageUrl && <div className="sh-achievement-coin" role="img" aria-label={`你的竞猜硬币：${coinHonor.label}`}>
        <Image src={coinHonor.imageUrl} alt="" width={256} height={256} sizes="220px" />
      </div>}
      <div className="sh-event-stats">
        <div><CalendarDays size={17} /><span>截止时间<b>{dateTime(predictionLockAt)} · 北京时间</b></span></div>
        <div><Users size={17} /><span>参与预测<b>{participantCount} 人</b></span></div>
        <div><ShieldCheck size={17} /><span>{progressLabel}<b>{progressValue}</b></span></div>
        <div><Medal size={17} /><span>目前得分<b>{eventScore?.totalScore ?? "--"} / 30 分</b></span></div>
      </div>
    </div>
  </section>;
}
