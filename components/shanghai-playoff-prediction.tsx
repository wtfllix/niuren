"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Check, CheckCircle2, Clock3, LockKeyhole, Save } from "lucide-react";
import { AccountLoginDialog } from "@/components/account-controls";
import { ShanghaiMatchSchedule } from "@/components/shanghai-match-schedule";
import { PlayoffPredictionPoster, type PlayoffPosterData } from "@/components/shanghai-playoff-poster";
import { ShanghaiPlayoffPredictionStats } from "@/components/shanghai-playoff-prediction-stats";
import { ShanghaiPredictionHero, ShanghaiTeamMark, type ShanghaiEventScore } from "@/components/shanghai-prediction-shared";
import {
  deriveScoringSets,
  resolveBracket,
  sanitizeBracketPicks,
  SHANGHAI_PLAYOFF_BRACKET,
  type BracketSource,
  type PlayoffMatchKey,
  type PlayoffPicks,
  type PlayoffSeeds,
  type PlayoffSeedKey,
} from "@/lib/shanghai-playoff-bracket";
import type { PlayoffPredictionStats, PredictionStageStatus, PredictionTeam, TournamentMatch } from "@/lib/shanghai-prediction-types";

type PlayoffData = {
  tournament: { id: string; slug: string; name: string; status: string; startAt: string; endAt: string };
  serverTime: string;
  predictionWindow: {
    openAt: string | null;
    lockAt: string | null;
    status: PredictionStageStatus;
    canModify: boolean;
  };
  seedStatus: { ready: boolean; count: number };
  seeds: { slotKey: PlayoffSeedKey; team: PredictionTeam }[];
  qualifiedTeams: PredictionTeam[];
  matches: {
    matchKey: PlayoffMatchKey;
    teamA: PredictionTeam | null;
    teamB: PredictionTeam | null;
    myPrediction: PredictionTeam | null;
    actualTeamA: PredictionTeam | null;
    actualTeamB: PredictionTeam | null;
    actualWinner: PredictionTeam | null;
  }[];
  myPredictionComplete: boolean;
  myPredictionUpdatedAt: string | null;
  participantCount: number;
  authenticated: boolean;
  score: ShanghaiEventScore | null;
  scoringStatus: { finalFourReady: boolean; grandFinalistsReady: boolean; championReady: boolean };
};

const sectionLabels = { winner: "胜者组", loser: "败者组", final: "总决赛" } as const;
const sectionHints = {
  winner: "胜者继续前进 · 败者进入败者组",
  loser: "胜者继续前进 · 败者淘汰",
  final: "胜者夺得冠军",
} as const;

// Display coordinates only. Match sources and advancement remain defined by SHANGHAI_PLAYOFF_BRACKET.
const bracketPlace: Record<PlayoffMatchKey, { column: number; row: number; shiftX?: number }> = {
  WB1: { column: 1, row: 1 }, WB2: { column: 1, row: 3 },
  WB3: { column: 1, row: 5 }, WB4: { column: 1, row: 7 },
  WB5: { column: 2, row: 2, shiftX: 28 }, WB6: { column: 2, row: 6, shiftX: 28 },
  WB7: { column: 3, row: 4, shiftX: 72 },
  LB1: { column: 2, row: 9 }, LB2: { column: 2, row: 11 },
  LB3: { column: 3, row: 9 }, LB4: { column: 3, row: 11 },
  LB5: { column: 4, row: 10 }, LB6: { column: 5, row: 10 },
  GF: { column: 6, row: 4 },
};

const bracketColumnOffsets = [0, 206, 412, 590, 752, 916, 1060] as const;
const bracketMatchWidth = 148;
const matchX = (matchKey: PlayoffMatchKey) => {
  const place = bracketPlace[matchKey];
  return bracketColumnOffsets[place.column - 1] + (place.shiftX ?? 0);
};

const bracketConnections = SHANGHAI_PLAYOFF_BRACKET.flatMap((definition) => [definition.sourceA, definition.sourceB].flatMap((source, slot) => {
  if (source.type !== "winner") return [];
  const from = bracketPlace[source.matchKey];
  const to = bracketPlace[definition.matchKey];
  const x1 = matchX(source.matchKey) + bracketMatchWidth;
  const y1 = (from.row - 1) * 82 + 96;
  const x2 = matchX(definition.matchKey);
  const y2 = (to.row - 1) * 82 + (slot === 0 ? 64 : 128);
  const elbowX = definition.matchKey === "GF" && source.matchKey === "WB7" ? x2 - 22 : x1 + 10 + slot * 4;
  const path = `M ${x1} ${y1} H ${elbowX} V ${y2} H ${x2}`;
  return [{ key: `${source.matchKey}-${definition.matchKey}-${slot}`, from: source.matchKey, to: definition.matchKey, path }];
}));

function sourceLabel(source: BracketSource) {
  if (source.type === "seed") return "首轮队伍";
  return `${source.matchKey} ${source.type === "winner" ? "胜者" : "败者"}`;
}

type ResolvedMatch = ReturnType<typeof resolveBracket>[number];
type MatchData = PlayoffData["matches"][number];
type BracketTeamState = "tbd" | "default" | "predicted" | "actual-winner" | "actual-winner-predicted" | "actual-loser" | "actual-loser-predicted";
type BracketPathState = "default" | "predicted" | "predicted-missed" | "actual";

function teamState(teamId: string | null, match: ResolvedMatch, actual: MatchData | undefined): BracketTeamState {
  if (!teamId) return "tbd";
  const predicted = match.winner === teamId;
  const actualWinnerId = actual?.actualWinner?.id;
  const actuallyPlayed = [actual?.actualTeamA?.id, actual?.actualTeamB?.id, actualWinnerId].includes(teamId);
  if (actualWinnerId && actuallyPlayed) {
    if (teamId === actualWinnerId) return predicted ? "actual-winner-predicted" : "actual-winner";
    return predicted ? "actual-loser-predicted" : "actual-loser";
  }
  return predicted ? "predicted" : "default";
}

function outcomePathState(match: ResolvedMatch, actual: MatchData | undefined, displayedTeams: readonly [string | null, string | null]): BracketPathState {
  const actualWinnerId = actual?.actualWinner?.id;
  if (actualWinnerId && displayedTeams.includes(actualWinnerId)) return "actual";
  if (match.winner) return actualWinnerId ? "predicted-missed" : "predicted";
  return "default";
}

function advancementPathState(from: PlayoffMatchKey, target: ResolvedMatch, predictions: ReadonlyMap<PlayoffMatchKey, ResolvedMatch>, actual: ReadonlyMap<PlayoffMatchKey, MatchData>): BracketPathState {
  const predictedWinnerId = predictions.get(from)?.winner;
  const actualWinnerId = actual.get(from)?.actualWinner?.id;
  const targetActual = actual.get(target.matchKey);
  const targetTeams = [target.teamA ?? targetActual?.actualTeamA?.id, target.teamB ?? targetActual?.actualTeamB?.id];
  if (actualWinnerId && targetTeams.includes(actualWinnerId)) return "actual";
  if (predictedWinnerId && targetTeams.includes(predictedWinnerId)) return actualWinnerId ? "predicted-missed" : "predicted";
  return "default";
}

function PlayoffTeamNode({ team, opponent, source, matchLabel, state, canChoose, onChoose }: {
  team: PredictionTeam | null;
  opponent: PredictionTeam | null;
  source: BracketSource;
  matchLabel: string;
  state: BracketTeamState;
  canChoose: boolean;
  onChoose: () => void;
}) {
  const sourceText = sourceLabel(source);
  const predicted = state === "predicted" || state === "actual-winner-predicted" || state === "actual-loser-predicted";
  const actualWinner = state === "actual-winner" || state === "actual-winner-predicted";
  const actualLoser = state === "actual-loser" || state === "actual-loser-predicted";
  return <button
    type="button"
    className={`sh-playoff-team-node is-${state}`}
    disabled={!team || !canChoose}
    onClick={onChoose}
    aria-pressed={predicted}
    aria-label={team ? `${matchLabel}：${team.shortName}${opponent ? ` 对 ${opponent.shortName}` : "，等待对手"}${actualWinner ? "，实际获胜" : actualLoser ? "，实际落败" : ""}${predicted ? "，我的预测" : ""}${canChoose ? "，点击预测其获胜" : ""}` : `${matchLabel}：等待 ${sourceText}`}
  >
    <span className="sh-playoff-team-orb">
      {team && <ShanghaiTeamMark team={team} size={32} />}
      {predicted && <span className="sh-playoff-team-pick" aria-hidden="true">选</span>}
      {actualWinner && <span className="sh-playoff-team-check" aria-hidden="true"><Check size={10} strokeWidth={3} /></span>}
    </span>
    <strong>{team?.shortName ?? "TBD"}</strong>
  </button>;
}

function PlayoffMatchNode({ definition, match, actual, teams, incomingStates, canModify, stageStatus, onChoose }: {
  definition: typeof SHANGHAI_PLAYOFF_BRACKET[number];
  match: ResolvedMatch;
  actual: MatchData | undefined;
  teams: Map<string, PredictionTeam>;
  incomingStates: readonly [BracketPathState, BracketPathState];
  canModify: boolean;
  stageStatus: "upcoming" | "open" | "locked";
  onChoose: (matchKey: PlayoffMatchKey, teamId: string) => void;
}) {
  const actualWinnerId = actual?.actualWinner?.id;
  const resultState = actualWinnerId && match.winner ? actualWinnerId === match.winner ? "is-correct" : "is-wrong" : "";
  const place = bracketPlace[definition.matchKey];
  const displayedTeamAId = match.teamA ?? actual?.actualTeamA?.id ?? null;
  const displayedTeamBId = match.teamB ?? actual?.actualTeamB?.id ?? null;
  const teamA = displayedTeamAId ? teams.get(displayedTeamAId) ?? null : null;
  const teamB = displayedTeamBId ? teams.get(displayedTeamBId) ?? null : null;
  const canChoose = Boolean(canModify && match.teamA && match.teamB && teamA && teamB);
  const outcomeWinnerId = actualWinnerId && [displayedTeamAId, displayedTeamBId].includes(actualWinnerId) ? actualWinnerId : match.winner;
  return <article
    id={definition.matchKey === "WB1" ? "winner-bracket" : definition.matchKey === "LB1" ? "loser-bracket" : definition.matchKey === "GF" ? "grand-final" : undefined}
    className={`sh-playoff-match${match.teamA && match.teamB ? " is-resolved" : " is-unresolved"}${match.winner ? " is-picked" : ""}${actualWinnerId ? " has-result" : ""}${resultState ? ` ${resultState}` : ""}`}
    style={{ gridColumn: place.column, gridRow: `${place.row} / span 2`, left: place.shiftX ?? 0 }}
    data-match-key={definition.matchKey}
  >
    <header>
      <span className="sh-playoff-match-headline"><b>{definition.matchKey}</b><span className="sh-playoff-match-title">{definition.label}</span></span>
      {definition.section === "loser" && <span className="sh-playoff-source">{sourceLabel(definition.sourceA)} <span aria-hidden="true">vs</span> {sourceLabel(definition.sourceB)}</span>}
      {actualWinnerId ? <i className={`sh-playoff-result-mark ${resultState}`} aria-label={resultState === "is-correct" ? "预测正确" : resultState === "is-wrong" ? "预测不同" : "已有实际赛果"}>{actual?.actualWinner?.shortName}</i> : stageStatus === "locked" && actual?.actualTeamA && actual.actualTeamB ? <i className="sh-playoff-result-mark is-pending" aria-label="实际赛果待确认">待</i> : null}
    </header>
    <svg className="sh-playoff-match-lines" viewBox="0 0 148 160" aria-hidden="true" focusable="false">
      <path className="is-base" d="M 74 64 H 118 M 74 128 H 118 M 118 64 V 128 M 118 96 H 148" />
      {definition.sourceA.type === "winner" && <path className={`is-${incomingStates[0]}`} d="M 0 64 H 16" />}
      {definition.sourceB.type === "winner" && <path className={`is-${incomingStates[1]}`} d="M 0 128 H 16" />}
      {outcomeWinnerId && <path className={`is-${outcomePathState(match, actual, [displayedTeamAId, displayedTeamBId])}`} d={outcomeWinnerId === displayedTeamAId ? "M 74 64 H 118 V 96 H 148" : "M 74 128 H 118 V 96 H 148"} />}
    </svg>
    <PlayoffTeamNode team={teamA} opponent={teamB} source={definition.sourceA} matchLabel={definition.label} state={teamState(teamA?.id ?? null, match, actual)} canChoose={canChoose} onChoose={() => teamA && onChoose(definition.matchKey, teamA.id)} />
    <span className="sh-playoff-vs" aria-hidden="true">VS</span>
    <PlayoffTeamNode team={teamB} opponent={teamA} source={definition.sourceB} matchLabel={definition.label} state={teamState(teamB?.id ?? null, match, actual)} canChoose={canChoose} onChoose={() => teamB && onChoose(definition.matchKey, teamB.id)} />
  </article>;
}

function timeLabel(value: string | null) {
  if (!value) return "";
  return new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai", dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}

export function ShanghaiPlayoffPrediction() {
  const [data, setData] = useState<PlayoffData | null>(null);
  const [scheduleMatches, setScheduleMatches] = useState<TournamentMatch[]>([]);
  const [picks, setPicks] = useState<PlayoffPicks>({});
  const [clock, setClock] = useState(0);
  const [serverOffset, setServerOffset] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const [loginOpen, setLoginOpen] = useState(false);
  const [activeView, setActiveView] = useState<"prediction" | "summary">("prediction");
  const [stats, setStats] = useState<PlayoffPredictionStats | null>(null);
  const [statsLoading, setStatsLoading] = useState(false);
  const [statsError, setStatsError] = useState("");
  const [statsRequested, setStatsRequested] = useState(false);

  const load = useCallback(() => fetch("/api/v1/tournaments/shanghai-2026/playoffs", { cache: "no-store" }).then(async (response) => {
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || "淘汰赛预测暂时无法读取。");
    return payload as PlayoffData;
  }).then((next) => {
    setData(next);
    setClock(Date.now());
    setServerOffset(new Date(next.serverTime).getTime() - Date.now());
    setPicks(Object.fromEntries(next.matches.flatMap((match) => match.myPrediction ? [[match.matchKey, match.myPrediction.id]] : [])) as PlayoffPicks);
    return next;
  }), []);

  useEffect(() => { void load().catch((cause) => setError(cause instanceof Error ? cause.message : "淘汰赛预测暂时无法读取。")); }, [load]);
  useEffect(() => {
    void fetch("/api/v1/tournaments/shanghai-2026", { cache: "no-store" }).then(async (response) => {
      if (!response.ok) return;
      const payload = await response.json() as { matches?: TournamentMatch[] };
      setScheduleMatches(payload.matches ?? []);
    }).catch(() => { /* The bracket remains available when the separate schedule request fails. */ });
  }, []);
  useEffect(() => { const timer = window.setInterval(() => setClock(Date.now()), 1_000); return () => window.clearInterval(timer); }, []);
  useEffect(() => { if (!toast) return; const timer = window.setTimeout(() => setToast(""), 2600); return () => window.clearTimeout(timer); }, [toast]);

  const seeds = useMemo(() => Object.fromEntries(data?.seeds.map((item) => [item.slotKey, item.team.id]) ?? []) as PlayoffSeeds, [data]);
  const teamById = useMemo(() => new Map([...(data?.qualifiedTeams ?? []), ...(data?.seeds.map((item) => item.team) ?? [])].map((team) => [team.id, team])), [data]);
  const resolved = useMemo(() => resolveBracket({ seeds, picks }), [seeds, picks]);
  const resolvedByMatch = useMemo(() => new Map(resolved.map((match) => [match.matchKey, match])), [resolved]);
  const scoringSets = useMemo(() => deriveScoringSets(resolved), [resolved]);
  const posterData = useMemo<PlayoffPosterData>(() => ({
    finalFour: scoringSets.finalFour.flatMap((id) => teamById.get(id) ?? []),
    finalists: scoringSets.grandFinalists.flatMap((id) => teamById.get(id) ?? []),
    champion: scoringSets.champion[0] ? teamById.get(scoringSets.champion[0]) ?? null : null,
  }), [scoringSets, teamById]);
  const actualByMatch = useMemo(() => new Map(data?.matches.map((match) => [match.matchKey, match]) ?? []), [data]);
  const effectiveNow = clock + serverOffset;
  const stageStatus = useMemo<"upcoming" | "open" | "locked">(() => {
    const window = data?.predictionWindow;
    if (!window?.openAt || !window.lockAt) return "upcoming";
    if (effectiveNow < new Date(window.openAt).getTime()) return "upcoming";
    if (effectiveNow >= new Date(window.lockAt).getTime()) return "locked";
    return "open";
  }, [data, effectiveNow]);
  const canModify = Boolean(data?.seedStatus.ready && stageStatus === "open");
  const progress = Object.keys(picks).length;
  const playoffSchedule = scheduleMatches.filter((match) => /淘汰|胜者|败者|总决赛|八强|四强/.test(match.stage));
  const visibleSchedule = playoffSchedule.length ? playoffSchedule : scheduleMatches;
  const actualChampion = actualByMatch.get("GF")?.actualWinner ?? null;
  const predictedChampionId = resolvedByMatch.get("GF")?.winner;
  const predictedChampion = predictedChampionId ? teamById.get(predictedChampionId) ?? null : null;
  const championTeam = actualChampion ?? predictedChampion;
  const championPredictionMiss = actualChampion && predictedChampion && actualChampion.id !== predictedChampion.id ? predictedChampion : null;

  function choose(matchKey: PlayoffMatchKey, teamId: string) {
    if (!canModify) return;
    setError("");
    setPicks((current) => sanitizeBracketPicks({ seeds, picks: { ...current, [matchKey]: teamId } }));
  }

  async function save() {
    if (progress !== 14 || busy) return;
    if (!data?.authenticated) { setLoginOpen(true); return; }
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/v1/tournaments/shanghai-2026/predictions/playoffs", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ picks }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "淘汰赛预测保存失败。");
      await load();
      setToast("淘汰赛完整预测已保存");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "淘汰赛预测保存失败。"); }
    finally { setBusy(false); }
  }

  async function loadStats() {
    setStatsLoading(true);
    setStatsError("");
    try {
      const response = await fetch("/api/v1/tournaments/shanghai-2026/playoffs/stats");
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "预测统计暂时无法读取。");
      setStats(payload as PlayoffPredictionStats);
    } catch (cause) {
      setStatsError(cause instanceof Error ? cause.message : "预测统计暂时无法读取。");
    } finally { setStatsLoading(false); }
  }

  function showSummary() {
    setActiveView("summary");
    if (!statsRequested) {
      setStatsRequested(true);
      void loadStats();
    }
  }

  if (!data) return <div className="sh-page"><section className="sh-loading shell" role="status">{error || "正在读取淘汰赛…"}</section></div>;

  const actualResultCount = data.matches.filter((match) => match.actualWinner).length;
  const lifecycle = data.scoringStatus.championReady ? "全部结束"
    : actualResultCount ? "比赛进行"
      : stageStatus === "locked" ? "已锁盘"
        : stageStatus === "open" ? "预测开放"
          : data.seedStatus.ready ? "对阵已确认未开放" : "尚无 8 强";

  const qualifiedCount = data.qualifiedTeams.length;
  const waitingTitle = qualifiedCount === 0 ? "淘汰赛对阵尚未确定" : qualifiedCount < 8 ? `已有 ${qualifiedCount} / 8 支战队晋级` : "8 支晋级战队已确定";
  const waitingCopy = qualifiedCount === 0
    ? "小组赛结束后将确认 8 支晋级战队与首轮对阵。"
    : qualifiedCount < 8 ? "其余晋级战队将在后续小组赛结束后产生。" : "等待管理员确认四场首轮对阵，确认后即可查看完整双败路径。";

  return <div className="sh-page sh-playoff-page">
    <div className={`shell sh-prediction-layout${visibleSchedule.length ? "" : " is-schedule-empty"}${activeView === "summary" ? " is-summary-view" : ""}`}>
      <ShanghaiPredictionHero
        subtitle="淘汰赛预测"
        predictionLockAt={data.predictionWindow.lockAt}
        effectiveNow={effectiveNow}
        participantCount={data.participantCount}
        progressValue={`${progress} / 14 场`}
        eventScore={data.score}
      />
      {activeView === "prediction" && <ShanghaiMatchSchedule matches={visibleSchedule} serverTime={data.serverTime} tournamentId={data.tournament.id} title={playoffSchedule.length ? "淘汰赛赛程" : "赛事赛程"} />}
      <main className="sh-workspace" aria-labelledby="sh-playoff-title">
        <header><div><p>DOUBLE ELIMINATION</p><h2 id="sh-playoff-title">{activeView === "prediction" ? "淘汰赛预测" : "我的淘汰赛预测"}</h2></div><span>{activeView === "prediction" ? `${lifecycle} · 一次预测完整双败路径` : progress === 14 ? "预测完成 14 / 14" : `还差 ${14 - progress} 场预测`}</span></header>
        <section className="sh-wizard sh-playoff-workspace">
          <header className="sh-playoff-toolbar">
            <div><span>预测进度</span><strong>{progress} / 14</strong><small>完整后一次保存 · 淘汰赛最高可得 18 分</small></div>
            <nav aria-label="淘汰赛页面导航"><button type="button" className={activeView === "prediction" ? "is-active" : undefined} aria-pressed={activeView === "prediction"} onClick={() => setActiveView("prediction")}>对阵预测</button><button type="button" className={activeView === "summary" ? "is-active" : undefined} aria-pressed={activeView === "summary"} onClick={showSummary}>汇总</button></nav>
          </header>
          {activeView === "prediction" ? !data.seedStatus.ready ? <section className="sh-playoff-waiting">
            <Clock3 size={32} />
            <div><p>PLAYOFF BRACKET</p><h2>{waitingTitle}</h2><span>{waitingCopy}</span></div>
            <strong>当前晋级情况：{qualifiedCount} / 8</strong>
            {data.qualifiedTeams.length > 0 && <ul>{data.qualifiedTeams.map((item) => <li key={item.id}><ShanghaiTeamMark team={item} size={38} /><b>{item.shortName}</b></li>)}</ul>}
            <small>预测尚未开放</small>
          </section> : <>
            {stageStatus !== "open" && <p className="sh-playoff-state">{stageStatus === "locked" ? <><LockKeyhole size={16} />预测已锁定 · 等待赛果</> : <><Clock3 size={16} />{data.predictionWindow.openAt ? `首轮对阵已确认 · 预测将于 ${timeLabel(data.predictionWindow.openAt)} 开放` : "首轮对阵已确认 · 预测开放时间等待公布"}</>}</p>}
            <div className="sh-playoff-save-bar">
              <span>{data.myPredictionUpdatedAt ? `最后保存：${timeLabel(data.myPredictionUpdatedAt)}` : "完整预测后可保存"}</span>
              {canModify && <button type="button" disabled={progress !== 14 || busy} onClick={() => void save()}><Save size={17} />{busy ? "正在保存…" : data.myPredictionComplete ? "保存全部修改" : "保存淘汰赛预测"}</button>}
              {!canModify && stageStatus === "locked" && <strong><LockKeyhole size={15} />预测已锁定</strong>}
            </div>
            <div className="sh-playoff-bracket-viewport" aria-label="上海冠军赛双败淘汰赛预测图" tabIndex={0}>
              <div className="sh-playoff-bracket-key" aria-hidden="true"><span>首轮</span><span>胜者半决 / 败者首轮</span><span>胜者组决赛</span><span>败者组半决</span><span>败者组决赛</span><span>总决赛</span><span>冠军</span></div>
              <div className="sh-playoff-bracket-grid">
                <div className="sh-playoff-track-label is-winner" aria-hidden="true"><small>WINNERS</small><strong>胜者组</strong></div>
                <div className="sh-playoff-track-label is-loser" aria-hidden="true"><small>LOSERS</small><strong>败者组</strong></div>
                <svg className="sh-playoff-connectors" viewBox="0 0 1170 980" aria-hidden="true" focusable="false">
                  {bracketConnections.map((link) => <path key={link.key} d={link.path} className={`is-${advancementPathState(link.from, resolvedByMatch.get(link.to)!, resolvedByMatch, actualByMatch)}`} data-from={link.from} data-to={link.to} />)}
                  <path className={`is-champion is-${actualChampion ? "actual" : predictedChampion ? "predicted" : "default"}`} d="M 1064 342 H 1092" data-from="GF" data-to="champion" />
                </svg>
                {(["winner", "loser", "final"] as const).map((section) => <section className={`sh-playoff-lane is-${section}`} key={section} aria-label={sectionLabels[section]}>
                  <header><div><p>{section === "winner" ? "WINNERS" : section === "loser" ? "LOSERS" : "GRAND FINAL"}</p><h3>{sectionLabels[section]}</h3></div><span>{sectionHints[section]}</span></header>
                  {SHANGHAI_PLAYOFF_BRACKET.filter((definition) => definition.section === section).map((definition) => <PlayoffMatchNode
                    key={definition.matchKey}
                    definition={definition}
                    match={resolvedByMatch.get(definition.matchKey)!}
                    actual={actualByMatch.get(definition.matchKey)}
                    teams={teamById}
                    incomingStates={[definition.sourceA.type === "winner" ? advancementPathState(definition.sourceA.matchKey, resolvedByMatch.get(definition.matchKey)!, resolvedByMatch, actualByMatch) : "default", definition.sourceB.type === "winner" ? advancementPathState(definition.sourceB.matchKey, resolvedByMatch.get(definition.matchKey)!, resolvedByMatch, actualByMatch) : "default"]}
                    canModify={canModify}
                    stageStatus={stageStatus}
                    onChoose={choose}
                  />)}
                </section>)}
                <article className={`sh-playoff-champion${actualChampion ? " is-actual" : championTeam ? " is-predicted" : " is-tbd"}${actualChampion && predictedChampion?.id === actualChampion.id ? " is-predicted-correct" : ""}`} style={{ gridColumn: 7, gridRow: "4 / span 2" }} aria-label={championTeam ? `${actualChampion ? "最终冠军" : "预测冠军"}：${championTeam.name}${championPredictionMiss ? `；你预测 ${championPredictionMiss.name}` : ""}` : "最终冠军待定"}>
                  <small>{actualChampion ? "冠军" : championTeam ? "预测冠军" : "冠军待定"}</small>
                  <span className="sh-playoff-champion-orb">{championTeam ? <ShanghaiTeamMark team={championTeam} size={32} /> : <span aria-hidden="true">?</span>}</span>
                  <strong>{championTeam?.shortName ?? "TBD"}</strong>
                  {championPredictionMiss && <span className="sh-playoff-champion-missed-pick">你预测 {championPredictionMiss.shortName}</span>}
                </article>
              </div>
            </div>
          </> : <section className="sh-playoff-summary-view" aria-label="淘汰赛预测汇总">
            <header><div><p>MY PLAYOFF PICKS</p><h3>我的淘汰赛预测</h3></div><strong>{progress === 14 ? "预测完成 14 / 14" : `还差 ${14 - progress} 场预测`}</strong></header>
            <div className="sh-playoff-summary-layout">
              <ShanghaiPlayoffPredictionStats stats={stats} teams={teamById} loading={statsLoading} error={statsError} onRetry={() => void loadStats()} />
              <PlayoffPredictionPoster data={posterData} onReturn={() => setActiveView("prediction")} />
            </div>
          </section>}
          {error && <p className="sh-error" role="alert">{error}</p>}
        </section>
      </main>
    </div>
    {toast && <div className="sh-toast" role="status"><CheckCircle2 size={18} />{toast}</div>}
    {loginOpen && <AccountLoginDialog returnTo="/games/shanghai-2026-playoffs" onClose={() => setLoginOpen(false)} />}
  </div>;
}
