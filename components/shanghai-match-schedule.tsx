"use client";

import { useEffect, useRef } from "react";
import { ShanghaiTeamMark } from "@/components/shanghai-prediction-shared";
import type { TournamentMatch } from "@/lib/shanghai-prediction-types";

const shanghaiDateKeyFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit",
});

function shanghaiDateKey(value: string) {
  return shanghaiDateKeyFormatter.format(new Date(value));
}

function matchTime(value: string | null) {
  if (!value) return { date: "日期待定", time: "时间待定" };
  const date = new Date(value);
  return {
    date: `${new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai", month: "2-digit", day: "2-digit" }).format(date)} ${new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai", weekday: "short" }).format(date)}`,
    time: new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai", hour: "2-digit", minute: "2-digit", hour12: false }).format(date),
  };
}

const matchStatusLabels = {
  scheduled: "未开始",
  live: "进行中",
  completed: "已结束",
  cancelled: "已取消",
} as const;

export function ShanghaiMatchSchedule({ matches, serverTime, tournamentId, title = "小组赛赛程" }: {
  matches: TournamentMatch[];
  serverTime: string;
  tournamentId: string;
  title?: string;
}) {
  const scheduleTrackRef = useRef<HTMLDivElement>(null);
  const positionedScheduleDayRef = useRef("");

  useEffect(() => {
    if (!matches.length) return;
    const today = shanghaiDateKey(serverTime);
    const positionKey = `${tournamentId}:${today}`;
    if (positionedScheduleDayRef.current === positionKey) return;
    const todayMatchIndex = matches.findIndex((match) => match.startsAt && shanghaiDateKey(match.startsAt) === today);
    if (todayMatchIndex < 0) return;

    const frame = window.requestAnimationFrame(() => {
      const track = scheduleTrackRef.current;
      const target = track?.children.item(todayMatchIndex);
      if (!(track instanceof HTMLElement) || !(target instanceof HTMLElement)) return;
      const trackRect = track.getBoundingClientRect();
      const targetRect = target.getBoundingClientRect();
      track.scrollTo({
        left: track.scrollLeft + targetRect.left - trackRect.left,
        top: track.scrollTop + targetRect.top - trackRect.top,
        behavior: "auto",
      });
      positionedScheduleDayRef.current = positionKey;
    });
    return () => window.cancelAnimationFrame(frame);
  }, [matches, serverTime, tournamentId]);

  if (!matches.length) return null;

  return <section className="sh-schedule" aria-labelledby="sh-schedule-title">
    <header><div><p>MATCH SCHEDULE</p><h2 id="sh-schedule-title">{title}</h2></div><span><i className="sh-schedule-wide-hint">北京时间 · 纵向滚动</i><i className="sh-schedule-narrow-hint">北京时间 · 横向滑动</i></span></header>
    <div className="sh-schedule-track" ref={scheduleTrackRef}>{matches.map((match) => {
      const starts = matchTime(match.startsAt);
      const teams = [match.teamA, match.teamB];
      const hasScore = match.teamAScore !== null && match.teamBScore !== null;
      const showScore = hasScore && (match.status === "live" || match.status === "completed");
      return <article className={`sh-match-card is-${match.status}`} key={match.id}>
        <header className="sh-match-meta">
          <small className={`sh-match-status is-${match.status}`}>{matchStatusLabels[match.status]}</small>
          <div className="sh-match-date"><strong>{starts.date}</strong></div>
          <small className="sh-match-stage">{match.stage}</small>
        </header>
        <div className="sh-match-versus">{teams.map((team, index) => <div className="sh-match-side" key={team?.id ?? index}>
          {team ? <><ShanghaiTeamMark team={team} size={44} /><strong>{team.shortName}</strong></> : <><span className="sh-match-tbd">?</span><strong>待定</strong></>}
        </div>)}<b className="sh-match-format">BO{match.bestOf}</b></div>
        {showScore
          ? <strong className="sh-match-clock is-score" aria-label={`比分 ${match.teamAScore} 比 ${match.teamBScore}`}>{match.teamAScore} : {match.teamBScore}</strong>
          : <time className="sh-match-clock" dateTime={match.startsAt ?? undefined}>{starts.time}</time>}
      </article>;
    })}</div>
  </section>;
}
