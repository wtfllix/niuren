"use client";

import Image from "next/image";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BarChart3, CalendarDays, Check, CheckCircle2, Clock3, LockKeyhole, LogIn, Medal, Save, ShieldCheck, Trophy, Users, XCircle } from "lucide-react";
import { AccountLoginDialog } from "@/components/account-controls";
import { ShanghaiPredictionSummaryPoster } from "@/components/shanghai-prediction-summary";
import { getHonorById } from "@/lib/account-honors";
import { shanghaiRosterRoleLabels, shanghaiTeamProfiles } from "@/lib/shanghai-team-profiles";
import type { GroupPrediction, GroupResult, GroupScore, PredictionGroup, PredictionTeam, TournamentMatch, TournamentPhase } from "@/lib/shanghai-prediction-types";

type TournamentData = {
  tournament: { id: string; slug: string; name: string; startAt: string; endAt: string; predictionLockAt: string | null; phase: TournamentPhase; serverTime: string };
  groups: PredictionGroup[];
  predictionStats: { groupId: string; participantCount: number; teams: { teamId: string; undefeatedCount: number; qualifiedCount: number }[] }[];
  matches: TournamentMatch[];
  participantCount: number;
  authenticated: boolean;
  myPredictions: GroupPrediction[];
  results: GroupResult[];
  score: { total: number; maximum: number; groups: GroupScore[] } | null;
};

type EventScore = {
  groupScore: number;
  quarterfinalScore: number;
  semifinalScore: number;
  finalScore: number;
  totalScore: number;
  coinTier: "none" | "bronze" | "silver" | "gold" | "diamond";
};

type Draft = { undefeatedTeamId: string; qualifiedTeamId: string };
const emptyDraft: Draft = { undefeatedTeamId: "", qualifiedTeamId: "" };
const shanghaiDateKeyFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit",
});

function shanghaiDateKey(value: string) {
  return shanghaiDateKeyFormatter.format(new Date(value));
}

function selectionPercent(count: number, total: number) {
  return total ? Math.round(count / total * 100) : 0;
}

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

const groupStandingRecords = ["2-0", "2-1", "1-2", "0-2"] as const;

function TeamMark({ team, size = 44, prominent = false }: { team: PredictionTeam; size?: number; prominent?: boolean }) {
  return <span className={`sh-team-mark${prominent ? " is-prominent" : ""}`} style={prominent ? undefined : { width: size, height: size }}>
    {team.logo ? <Image src={team.logo} alt="" width={size} height={size} /> : <strong>{team.shortName}</strong>}
  </span>;
}

function teamById(group: PredictionGroup, id: string) {
  return group.teams.find((team) => team.id === id);
}

function HitLabel({ hit }: { hit: GroupScore["undefeatedHit"] }) {
  if (hit === "perfect") return <span className="is-perfect"><CheckCircle2 size={15} />完全命中</span>;
  if (hit === "qualified") return <span className="is-qualified"><Check size={15} />晋级命中</span>;
  return <span className="is-miss"><XCircle size={15} />未晋级</span>;
}

export function ShanghaiPrediction() {
  const [data, setData] = useState<TournamentData | null>(null);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [activeView, setActiveView] = useState("");
  const [busyGroup, setBusyGroup] = useState("");
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const [loginOpen, setLoginOpen] = useState(false);
  const [clock, setClock] = useState(0);
  const [serverOffset, setServerOffset] = useState(0);
  const [eventScore, setEventScore] = useState<EventScore | null>(null);
  const [analysisGroupId, setAnalysisGroupId] = useState("");
  const scheduleTrackRef = useRef<HTMLDivElement>(null);
  const positionedScheduleDayRef = useRef("");

  const load = useCallback(() => {
    return fetch("/api/v1/tournaments/shanghai-2026", { cache: "no-store" }).then(async (response) => {
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "预测服务暂时无法读取。");
      return payload as TournamentData;
    }).then(async (next) => {
      setData(next);
      setClock(Date.now());
      setServerOffset(new Date(next.tournament.serverTime).getTime() - Date.now());
      setDrafts(Object.fromEntries(next.groups.map((group) => {
        const saved = next.myPredictions.find((prediction) => prediction.groupId === group.id);
        return [group.id, saved ? { undefeatedTeamId: saved.undefeatedTeamId, qualifiedTeamId: saved.qualifiedTeamId } : { ...emptyDraft }];
      })));
      setActiveView((current) => {
        if (current === "summary" || next.groups.some((group) => group.id === current)) return current;
        return next.groups.find((group) => !next.myPredictions.some((prediction) => prediction.groupId === group.id))?.id ?? "summary";
      });
      setAnalysisGroupId((current) => next.groups.some((group) => group.id === current) ? current : next.groups[0]?.id ?? "");
      if (next.authenticated) {
        try {
          const scoreResponse = await fetch("/api/v1/tournaments/shanghai-2026/score/me", { cache: "no-store" });
          setEventScore(scoreResponse.ok ? await scoreResponse.json() as EventScore : null);
        } catch {
          setEventScore(null);
        }
      } else {
        setEventScore(null);
      }
      return next;
    });
  }, []);

  useEffect(() => { void load().catch((cause) => setError(cause instanceof Error ? cause.message : "预测服务暂时无法读取。")); }, [load]);
  useEffect(() => { const timer = window.setInterval(() => setClock(Date.now()), 1_000); return () => window.clearInterval(timer); }, []);
  useEffect(() => { if (!toast) return; const timer = window.setTimeout(() => setToast(""), 2600); return () => window.clearTimeout(timer); }, [toast]);

  const phase = useMemo<TournamentPhase>(() => {
    if (!data || data.tournament.phase !== "open" || !data.tournament.predictionLockAt) return data?.tournament.phase ?? "draft";
    return clock && clock + serverOffset >= new Date(data.tournament.predictionLockAt).getTime() ? "locked" : "open";
  }, [clock, data, serverOffset]);
  const completed = data?.myPredictions.length ?? 0;
  const activeGroup = data?.groups.find((group) => group.id === activeView) ?? null;
  const effectiveNow = clock + serverOffset;
  const matches = data?.matches ?? [];
  const currentScore = eventScore?.totalScore;
  const coinHonor = eventScore?.coinTier && eventScore.coinTier !== "none"
    ? getHonorById(`shanghai_pickem_${eventScore.coinTier}`)
    : null;

  useEffect(() => {
    if (!data || !data.matches.length) return;
    const today = shanghaiDateKey(data.tournament.serverTime);
    const positionKey = `${data.tournament.id}:${today}`;
    if (positionedScheduleDayRef.current === positionKey) return;
    const todayMatchIndex = data.matches.findIndex((match) => match.startsAt && shanghaiDateKey(match.startsAt) === today);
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
  }, [data]);

  function select(groupId: string, field: keyof Draft, teamId: string) {
    setError("");
    setDrafts((current) => ({ ...current, [groupId]: { ...(current[groupId] ?? emptyDraft), [field]: teamId } }));
  }

  async function save(group: PredictionGroup) {
    const draft = drafts[group.id] ?? emptyDraft;
    if (!draft.undefeatedTeamId || !draft.qualifiedTeamId) { setError("请先选择两支晋级队伍。"); return; }
    if (!data?.authenticated) { setLoginOpen(true); return; }
    setBusyGroup(group.id); setError("");
    try {
      const response = await fetch("/api/v1/tournaments/shanghai-2026/predictions", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ groupId: group.id, ...draft }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "预测保存失败。");
      setToast(`${group.name} 组预测已保存`);
      const next = await load();
      const firstIncomplete = next.groups.find((candidate) => !next.myPredictions.some((prediction) => prediction.groupId === candidate.id));
      setActiveView(firstIncomplete?.id ?? "summary");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "预测保存失败。"); }
    finally { setBusyGroup(""); }
  }

  if (!data) return <div className="sh-page"><section className="sh-loading shell" role="status">{error || "正在读取赛事…"}</section></div>;

  const renderSummary = () => {
    const analysisGroup = data.groups.find((group) => group.id === analysisGroupId) ?? data.groups[0];
    const analysisStats = data.predictionStats.find((group) => group.groupId === analysisGroup?.id);
    const statByTeam = new Map(analysisStats?.teams.map((team) => [team.teamId, team]));
    const sampleSize = analysisStats?.participantCount ?? 0;
    const analysisColumns = [
      { key: "undefeatedCount", label: "2-0" },
      { key: "qualifiedCount", label: "晋级" },
    ] as const;
    return <section className="sh-summary" aria-labelledby="sh-summary-title">
      <header>
        <div><p>MY GROUP PICKS</p><h2 id="sh-summary-title">我的小组赛预测</h2></div>
        <strong>{completed} / 4</strong>
      </header>
      {data.score ? <div className="sh-total-score"><Trophy size={22} /><span>小组赛预测成绩</span><strong>{data.score.total} / {data.score.maximum} 分</strong></div>
        : <p className="sh-summary-state">{phase === "open" ? "预测仍可修改" : phase === "locked" ? "预测已锁定 · 等待赛果" : "活动已结束"}</p>}
      <div className="sh-summary-grid">
        <aside className="sh-summary-analysis" aria-label="预测数据分析">
          <header><div><p>PREDICTION INSIGHTS</p><h3>分组选择率</h3></div><span><BarChart3 size={16} />{sampleSize} 份预测</span></header>
          <nav aria-label="选择统计分组">{data.groups.map((group) => <button type="button" className={analysisGroup?.id === group.id ? "is-active" : undefined} aria-label={`${group.name} 组数据`} aria-pressed={analysisGroup?.id === group.id} onClick={() => setAnalysisGroupId(group.id)} key={group.id}>{group.name}组</button>)}</nav>
          {analysisGroup && <div className="sh-analysis-chart" role="group" aria-label={`${analysisGroup.name} 组预测选择率`}>
            <div className="sh-analysis-columns">{analysisColumns.map((column) => <section key={column.key}>
              <strong>{column.label}</strong>
              <div className={`sh-analysis-bar${sampleSize ? "" : " is-empty"}`} aria-label={`${column.label}选择率`}>
                {sampleSize ? analysisGroup.teams.map((team, index) => {
                  const count = statByTeam.get(team.id)?.[column.key] ?? 0;
                  const rate = selectionPercent(count, sampleSize);
                  return count > 0 ? <span className={`is-team-${index + 1}`} style={{ flexGrow: count }} aria-label={`${team.shortName} ${rate}%，${count} 票`} key={team.id}>
                    {rate >= 9 && <b>{team.shortName}<small>{rate}%</small></b>}
                  </span> : null;
                }) : <em>暂无数据</em>}
              </div>
            </section>)}</div>
            <ul className="sh-analysis-legend" aria-label="队伍图例">{analysisGroup.teams.map((team, index) => <li key={team.id}><i className={`is-team-${index + 1}`} aria-hidden="true" /><span>{team.shortName}</span></li>)}</ul>
          </div>}
          <p>按本组已保存预测实时统计</p>
        </aside>
        <ShanghaiPredictionSummaryPoster groups={data.groups} predictions={data.myPredictions} />
      </div>
    </section>;
  };

  const renderGroup = (group: PredictionGroup) => {
    const draft = drafts[group.id] ?? emptyDraft;
    const saved = data.myPredictions.find((prediction) => prediction.groupId === group.id);
    const groupScore = data.score?.groups.find((score) => score.groupId === group.id);
    const locked = phase !== "open";
    return <section className="sh-group" id={`group-${group.name}`} aria-labelledby={`group-title-${group.name}`}>
      <header className="sh-group-heading">
        <div><p>{group.name} GROUP</p><h2 id={`group-title-${group.name}`}>{group.name} 组</h2></div>
        <div className="sh-live-ranking"><span>实时排名</span>{(group.standings ?? []).length === 4
          ? <ol>{group.standings.map((standing) => <li key={standing.teamId}><b>{standing.position}</b>{teamById(group, standing.teamId)?.shortName}<em>{groupStandingRecords[standing.position - 1]}</em></li>)}</ol>
          : <small>排名待更新</small>}</div>
        <span>{group.participantCount} 人已预测</span>
        {groupScore && <strong>{groupScore.score} / 3</strong>}
      </header>

      <div className="sh-pick-table" role="group" aria-label={`${group.name} 组预测`}>
        <div className="sh-pick-row is-header"><span>队伍</span><span>2-0</span><span>晋级</span></div>
        {group.teams.map((team) => {
          const undefeated = draft.undefeatedTeamId === team.id;
          const qualified = draft.qualifiedTeamId === team.id;
          const profile = shanghaiTeamProfiles[team.id];
          return <div className={`sh-pick-row${undefeated || qualified ? " is-selected" : ""}`} key={team.id}>
            <span className="sh-pick-team">
              <TeamMark team={team} size={92} prominent />
              <span className="sh-team-identity">
                <strong>
                  {profile && <Image className="sh-team-country" src={profile.country.icon} alt={profile.country.label} width={22} height={16} />}
                  <span className="sh-team-short-name">{team.shortName}</span>
                </strong>
                <small>{team.name}</small>
              </span>
              {profile && <span className="sh-team-profile">
                <b>{profile.region}</b>
                <span className="sh-team-seed">{profile.seed} 号种子</span>
                {!profile.qualification.startsWith("冠军赛积分") && <small>{profile.qualification}</small>}
              </span>}
              <span className="sh-team-roster">
                <b>首发阵容</b>
                <span>{profile?.roster.map((player) => <span key={player.role}>
                  <small>{shanghaiRosterRoleLabels[player.role]}</small><strong className={player.id.length > 9 ? "is-long" : undefined}>{player.id}</strong>
                </span>)}</span>
              </span>
            </span>
            <label className={!undefeated && (locked || qualified) ? "is-disabled" : ""}>
              <input type="radio" name={`${group.id}-undefeated`} checked={undefeated} disabled={locked || qualified} onChange={() => select(group.id, "undefeatedTeamId", team.id)} />
              <span className="sh-pick-choice" aria-hidden="true"><b>2-0</b><Check size={13} /></span>
              <em className="sr-only">{team.shortName} 2-0 全胜晋级</em>
            </label>
            <label className={!qualified && (locked || undefeated) ? "is-disabled" : ""}>
              <input type="radio" name={`${group.id}-qualified`} checked={qualified} disabled={locked || undefeated} onChange={() => select(group.id, "qualifiedTeamId", team.id)} />
              <span className="sh-pick-choice" aria-hidden="true"><b>晋级</b><Check size={13} /></span>
              <em className="sr-only">{team.shortName} 另一支晋级</em>
            </label>
          </div>;
        })}
      </div>

      {groupScore && <div className="sh-result-line"><strong>本组 {groupScore.score} / 3</strong><HitLabel hit={groupScore.undefeatedHit} /><HitLabel hit={groupScore.qualifiedHit} /></div>}

      <div className="sh-submit-row">
        {locked ? <span className="sh-locked"><LockKeyhole size={15} />预测已锁定</span> : <span>{saved ? "已保存，可在截止前修改" : "每组独立保存"}</span>}
        {!locked && <button type="button" disabled={!draft.undefeatedTeamId || !draft.qualifiedTeamId || busyGroup === group.id} onClick={() => void save(group)}>
          {data.authenticated ? <Save size={17} /> : <LogIn size={17} />}{busyGroup === group.id ? "正在保存…" : saved ? "保存修改并继续" : `保存 ${group.name} 组并继续`}
        </button>}
      </div>
    </section>;
  };

  return <div className="sh-page">
    <div className={`shell sh-prediction-layout${matches.length ? "" : " is-schedule-empty"}`}>
    <section className="sh-event-panel" aria-labelledby="sh-title">
      <div className={`sh-event-content${coinHonor?.imageUrl ? " has-coin" : ""}`}>
        <div className="sh-event-copy">
          <p>VALORANT CHAMPIONS SHANGHAI</p>
          <h1 id="sh-title">2026 上海冠军赛</h1>
          <strong>小组赛预测</strong>
        </div>
        <div className="sh-countdown"><span>距离预测截止</span><strong>{remainingTime(data.tournament.predictionLockAt, effectiveNow)}</strong></div>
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
          <div><CalendarDays size={17} /><span>截止时间<b>{dateTime(data.tournament.predictionLockAt)} · 北京时间</b></span></div>
          <div><Users size={17} /><span>参与预测<b>{data.participantCount} 人</b></span></div>
          <div><ShieldCheck size={17} /><span>你的进度<b>{completed} / 4 组</b></span></div>
          <div><Medal size={17} /><span>目前得分<b>{currentScore ?? "--"} / 30 分</b></span></div>
        </div>
      </div>
    </section>
    {matches.length > 0 && <section className="sh-schedule" aria-labelledby="sh-schedule-title">
      <header><div><p>MATCH SCHEDULE</p><h2 id="sh-schedule-title">小组赛赛程</h2></div><span><i className="sh-schedule-wide-hint">北京时间 · 纵向滚动</i><i className="sh-schedule-narrow-hint">北京时间 · 横向滑动</i></span></header>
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
            {team ? <><TeamMark team={team} size={44} /><strong>{team.shortName}</strong></> : <><span className="sh-match-tbd">?</span><strong>待定</strong></>}
          </div>)}<b className="sh-match-format">BO{match.bestOf}</b></div>
          {showScore
            ? <strong className="sh-match-clock is-score" aria-label={`比分 ${match.teamAScore} 比 ${match.teamBScore}`}>{match.teamAScore} : {match.teamBScore}</strong>
            : <time className="sh-match-clock" dateTime={match.startsAt ?? undefined}>{starts.time}</time>}
        </article>;
      })}</div>
    </section>}
    <main className="sh-workspace" aria-labelledby="sh-prediction-title">
      <header>
        <div><p>GROUP PREDICTION</p><h2 id="sh-prediction-title">小组赛竞猜</h2></div>
        <span>选出每组两支晋级队伍</span>
      </header>
      <section className="sh-wizard" aria-label="小组赛预测向导">
        <header className="sh-wizard-top">
          <div className="sh-wizard-progress">
            <span>预测进度</span><strong>{completed} / 4</strong>
            <small>
              <b>规则</b>
              <span>每组选 1 支 2-0 队伍与 1 支其他晋级队伍<br />2-0 命中得 2 分；未 2-0 但晋级得 1 分；另一支晋级命中得 1 分</span>
            </small>
          </div>
          <nav className="sh-steps" aria-label="选择小组">
            {data.groups.map((group) => {
              const done = data.myPredictions.some((item) => item.groupId === group.id);
              return <button key={group.id} type="button" className={`${activeView === group.id ? "is-active" : ""}${done ? " is-done" : ""}`} onClick={() => setActiveView(group.id)} aria-current={activeView === group.id ? "step" : undefined}>
                {group.name}组{done && <Check size={14} />}
              </button>;
            })}
            <button type="button" className={activeView === "summary" ? "is-active is-summary" : "is-summary"} onClick={() => setActiveView("summary")}>汇总</button>
          </nav>
        </header>

        {phase === "draft" ? <section className="sh-waiting"><Clock3 size={28} /><div><h2>分组待公布</h2><p>正式分组和首场时间确认后，预测将在这里开放。</p></div></section>
          : activeView === "summary" ? renderSummary()
            : activeGroup ? renderGroup(activeGroup) : null}
        {error && <p className="sh-error" role="alert">{error}</p>}
      </section>
    </main>
    </div>
    {toast && <div className="sh-toast" role="status"><CheckCircle2 size={18} />{toast}</div>}
    {loginOpen && <AccountLoginDialog returnTo="/games/shanghai-2026-group" onClose={() => setLoginOpen(false)} />}
  </div>;
}
