"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Check, CheckCircle2, Clock3, LockKeyhole, Save, Trophy } from "lucide-react";
import { AccountLoginDialog } from "@/components/account-controls";
import { ShanghaiMatchSchedule } from "@/components/shanghai-match-schedule";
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
import type { PredictionStageStatus, PredictionTeam, TournamentMatch } from "@/lib/shanghai-prediction-types";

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
const bracketPlace: Record<PlayoffMatchKey, { column: number; row: number }> = {
  WB1: { column: 1, row: 1 }, WB2: { column: 1, row: 3 },
  WB3: { column: 1, row: 5 }, WB4: { column: 1, row: 7 },
  WB5: { column: 2, row: 2 }, WB6: { column: 2, row: 6 },
  WB7: { column: 3, row: 4 },
  LB1: { column: 2, row: 9 }, LB2: { column: 2, row: 11 },
  LB3: { column: 3, row: 9 }, LB4: { column: 3, row: 11 },
  LB5: { column: 4, row: 10 }, LB6: { column: 5, row: 10 },
  GF: { column: 6, row: 7 },
};

const bracketConnections = SHANGHAI_PLAYOFF_BRACKET.flatMap((definition) => [definition.sourceA, definition.sourceB].flatMap((source, slot) => {
  if (source.type === "seed") return [];
  const from = bracketPlace[source.matchKey];
  const to = bracketPlace[definition.matchKey];
  const x1 = (from.column - 1) * 148 + 124;
  const y1 = (from.row - 1) * 82 + 80;
  const x2 = (to.column - 1) * 148;
  const y2 = (to.row - 1) * 82 + (slot === 0 ? 44 : 116);
  // WB7's loser drops below LB5; route above that node instead of through its logo.
  const path = source.matchKey === "WB7" && definition.matchKey === "LB6"
    ? `M ${x1} ${y1} H 432 V 728 H 580 V ${y2} H ${x2}`
    : `M ${x1} ${y1} H ${x1 + 10 + slot * 4} V ${y2} H ${x2}`;
  return [{ key: `${source.matchKey}-${definition.matchKey}-${slot}`, from: source.matchKey, to: definition.matchKey, path, kind: source.type }];
}));

function sourceLabel(source: BracketSource) {
  if (source.type === "seed") return "首轮队伍";
  return `${source.matchKey} ${source.type === "winner" ? "胜者" : "败者"}`;
}

function PlayoffTeamNode({ team, opponent, source, matchLabel, selected, actualWinner, canChoose, onChoose }: {
  team: PredictionTeam | null;
  opponent: PredictionTeam | null;
  source: BracketSource;
  matchLabel: string;
  selected: boolean;
  actualWinner: boolean;
  canChoose: boolean;
  onChoose: () => void;
}) {
  const sourceText = sourceLabel(source);
  return <button
    type="button"
    className={`sh-playoff-team-node${team ? " is-ready" : " is-tbd"}${selected ? " is-selected" : ""}${actualWinner ? " is-actual" : ""}`}
    disabled={!team || !canChoose}
    onClick={onChoose}
    aria-pressed={selected}
    aria-label={team ? opponent ? `${matchLabel}：预测 ${team.shortName} 战胜 ${opponent.shortName}` : `${matchLabel}：${team.shortName} 等待对手` : `${matchLabel}：等待 ${sourceText}`}
    title={team ? `${team.name} · ${sourceText}${actualWinner ? " · 实际晋级" : ""}` : `${sourceText}待定`}
  >
    <span className="sh-playoff-team-orb">
      {team && <ShanghaiTeamMark team={team} size={32} />}
      {selected && <span className="sh-playoff-team-check" aria-hidden="true"><Check size={10} strokeWidth={3} /></span>}
      {actualWinner && <span className="sh-playoff-team-actual" aria-label="实际晋级">实</span>}
    </span>
    <strong>{team?.shortName ?? "TBD"}</strong>
  </button>;
}

function PlayoffMatchNode({ definition, match, actual, teams, canModify, stageStatus, onChoose }: {
  definition: typeof SHANGHAI_PLAYOFF_BRACKET[number];
  match: ReturnType<typeof resolveBracket>[number];
  actual: PlayoffData["matches"][number] | undefined;
  teams: Map<string, PredictionTeam>;
  canModify: boolean;
  stageStatus: "upcoming" | "open" | "locked";
  onChoose: (matchKey: PlayoffMatchKey, teamId: string) => void;
}) {
  const actualWinnerId = actual?.actualWinner?.id;
  const resultState = actualWinnerId && match.winner ? actualWinnerId === match.winner ? "is-correct" : "is-wrong" : "";
  const place = bracketPlace[definition.matchKey];
  const teamA = match.teamA ? teams.get(match.teamA) ?? null : null;
  const teamB = match.teamB ? teams.get(match.teamB) ?? null : null;
  const canChoose = Boolean(canModify && teamA && teamB);
  return <article
    id={definition.matchKey === "WB1" ? "winner-bracket" : definition.matchKey === "LB1" ? "loser-bracket" : definition.matchKey === "GF" ? "grand-final" : undefined}
    className={`sh-playoff-match${match.teamA && match.teamB ? " is-resolved" : " is-unresolved"}${match.winner ? " is-picked" : ""}${actualWinnerId ? " has-result" : ""}${resultState ? ` ${resultState}` : ""}`}
    style={{ gridColumn: place.column, gridRow: `${place.row} / span 2` }}
    data-match-key={definition.matchKey}
  >
    <header title={`${definition.label} · ${sourceLabel(definition.sourceA)} / ${sourceLabel(definition.sourceB)}`}><b>{definition.matchKey}</b><span className="sh-playoff-match-title">{definition.label}</span>{actualWinnerId ? <i className={`sh-playoff-result-mark ${resultState}`} aria-label={resultState === "is-correct" ? "预测正确" : resultState === "is-wrong" ? "预测不同" : "已有实际赛果"} title={`实际晋级：${actual?.actualWinner?.shortName}`}>{actual?.actualWinner?.shortName}</i> : stageStatus === "locked" && actual?.actualTeamA && actual.actualTeamB ? <i className="sh-playoff-result-mark is-pending" aria-label="实际赛果待确认">待</i> : null}</header>
    <svg className="sh-playoff-match-lines" viewBox="0 0 124 160" aria-hidden="true" focusable="false">
      <path className="is-base" d="M 62 44 H 96 M 62 116 H 96 M 96 44 V 116 M 96 80 H 124" />
      {definition.sourceA.type !== "seed" && <path className={teamA ? definition.sourceA.type === "winner" ? "is-incoming" : "is-incoming-loser" : "is-base"} d="M 0 44 H 14" />}
      {definition.sourceB.type !== "seed" && <path className={teamB ? definition.sourceB.type === "winner" ? "is-incoming" : "is-incoming-loser" : "is-base"} d="M 0 116 H 14" />}
      {match.winner && <path className="is-picked" d={match.winner === match.teamA ? "M 62 44 H 96 V 80 H 124" : "M 62 116 H 96 V 80 H 124"} />}
    </svg>
    <PlayoffTeamNode team={teamA} opponent={teamB} source={definition.sourceA} matchLabel={definition.label} selected={Boolean(teamA && match.winner === teamA.id)} actualWinner={Boolean(teamA && actualWinnerId === teamA.id)} canChoose={canChoose} onChoose={() => teamA && onChoose(definition.matchKey, teamA.id)} />
    <span className="sh-playoff-vs" aria-hidden="true">VS</span>
    <PlayoffTeamNode team={teamB} opponent={teamA} source={definition.sourceB} matchLabel={definition.label} selected={Boolean(teamB && match.winner === teamB.id)} actualWinner={Boolean(teamB && actualWinnerId === teamB.id)} canChoose={canChoose} onChoose={() => teamB && onChoose(definition.matchKey, teamB.id)} />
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
    <div className={`shell sh-prediction-layout${visibleSchedule.length ? "" : " is-schedule-empty"}`}>
      <ShanghaiPredictionHero
        subtitle="淘汰赛预测"
        predictionLockAt={data.predictionWindow.lockAt}
        effectiveNow={effectiveNow}
        participantCount={data.participantCount}
        progressValue={`${progress} / 14 场`}
        eventScore={data.score}
      />
      <ShanghaiMatchSchedule matches={visibleSchedule} serverTime={data.serverTime} tournamentId={data.tournament.id} title={playoffSchedule.length ? "淘汰赛赛程" : "赛事赛程"} />
      <main className="sh-workspace" aria-labelledby="sh-playoff-title">
        <header><div><p>DOUBLE ELIMINATION</p><h2 id="sh-playoff-title">淘汰赛预测</h2></div><span>{lifecycle} · 一次预测完整双败路径</span></header>
        <section className="sh-wizard sh-playoff-workspace">
          {!data.seedStatus.ready ? <section className="sh-playoff-waiting">
            <Clock3 size={32} />
            <div><p>PLAYOFF BRACKET</p><h2>{waitingTitle}</h2><span>{waitingCopy}</span></div>
            <strong>当前晋级情况：{qualifiedCount} / 8</strong>
            {data.qualifiedTeams.length > 0 && <ul>{data.qualifiedTeams.map((item) => <li key={item.id}><ShanghaiTeamMark team={item} size={38} /><b>{item.shortName}</b></li>)}</ul>}
            <small>预测尚未开放</small>
          </section> : <>
            <header className="sh-playoff-toolbar">
              <div><span>预测进度</span><strong>{progress} / 14</strong><small>完整后一次保存 · 淘汰赛最高可得 18 分</small></div>
              <nav aria-label="淘汰赛区域导航"><a href="#winner-bracket">胜者组</a><a href="#loser-bracket">败者组</a><a href="#grand-final">总决赛</a><a href="#playoff-summary">汇总</a></nav>
            </header>
            {stageStatus === "open" && <p className="sh-playoff-state">截止前可参考已公布的首轮赛果填写或修改，截止后统一锁定；按最终四强、总决赛队伍和冠军正常计分。</p>}
            {stageStatus !== "open" && <p className="sh-playoff-state">{stageStatus === "locked" ? <><LockKeyhole size={16} />预测已锁定 · 等待赛果</> : <><Clock3 size={16} />{data.predictionWindow.openAt ? `首轮对阵已确认 · 预测将于 ${timeLabel(data.predictionWindow.openAt)} 开放` : "首轮对阵已确认 · 预测开放时间等待公布"}</>}</p>}
            <div className="sh-playoff-bracket-viewport" aria-label="上海冠军赛双败淘汰赛预测图" tabIndex={0}>
              <div className="sh-playoff-bracket-key" aria-hidden="true"><span>首轮</span><span>胜者半决 / 败者首轮</span><span>胜者组决赛</span><span>败者组半决</span><span>败者组决赛</span><span>总决赛</span></div>
              <div className="sh-playoff-bracket-grid">
                <div className="sh-playoff-track-label is-winner" aria-hidden="true"><small>WINNERS</small><strong>胜者组</strong></div>
                <div className="sh-playoff-track-label is-loser" aria-hidden="true"><small>LOSERS</small><strong>败者组</strong></div>
                <svg className="sh-playoff-connectors" viewBox="0 0 864 980" aria-hidden="true" focusable="false">
                  {bracketConnections.map((link) => <path key={link.key} d={link.path} className={`is-${link.kind}${resolvedByMatch.get(link.from)?.winner ? " is-predicted" : ""}`} data-from={link.from} data-to={link.to} />)}
                </svg>
                {(["winner", "loser", "final"] as const).map((section) => <section className={`sh-playoff-lane is-${section}`} key={section} aria-label={sectionLabels[section]}>
                  <header><div><p>{section === "winner" ? "WINNERS" : section === "loser" ? "LOSERS" : "GRAND FINAL"}</p><h3>{sectionLabels[section]}</h3></div><span>{sectionHints[section]}</span></header>
                  {SHANGHAI_PLAYOFF_BRACKET.filter((definition) => definition.section === section).map((definition) => <PlayoffMatchNode
                    key={definition.matchKey}
                    definition={definition}
                    match={resolved.find((item) => item.matchKey === definition.matchKey)!}
                    actual={actualByMatch.get(definition.matchKey)}
                    teams={teamById}
                    canModify={canModify}
                    stageStatus={stageStatus}
                    onChoose={choose}
                  />)}
                </section>)}
              </div>
            </div>
            <section className="sh-playoff-summary" id="playoff-summary">
              <header><div><p>MY PLAYOFF PICKS</p><h3>你的淘汰赛预测</h3></div><Trophy size={25} /></header>
              <div>
                <section><span>最终四强 <b>4 支</b></span><ul>{scoringSets.finalFour.length ? scoringSets.finalFour.map((id) => <li key={id}>{teamById.get(id)?.shortName}</li>) : <li>等待完成路径</li>}</ul></section>
                <section><span>总决赛 <b>2 支</b></span><ul>{scoringSets.grandFinalists.length ? scoringSets.grandFinalists.map((id) => <li key={id}>{teamById.get(id)?.shortName}</li>) : <li>等待完成路径</li>}</ul></section>
                <section><span>冠军 <b>1 支</b></span><ul>{scoringSets.champion.length ? scoringSets.champion.map((id) => <li key={id}>{teamById.get(id)?.shortName}</li>) : <li>等待完成路径</li>}</ul></section>
              </div>
              <footer><div className="sh-playoff-summary-meta"><strong>淘汰赛最高 18 分</strong>{data.myPredictionUpdatedAt && <span>最后保存：{timeLabel(data.myPredictionUpdatedAt)}</span>}</div>
                {canModify && <button type="button" disabled={progress !== 14 || busy} onClick={() => void save()}><Save size={17} />{busy ? "正在保存…" : data.myPredictionComplete ? "保存全部修改" : "保存淘汰赛预测"}</button>}
                {!canModify && stageStatus === "locked" && <strong><LockKeyhole size={15} />预测已锁定</strong>}
              </footer>
            </section>
          </>}
          {error && <p className="sh-error" role="alert">{error}</p>}
        </section>
      </main>
    </div>
    {toast && <div className="sh-toast" role="status"><CheckCircle2 size={18} />{toast}</div>}
    {loginOpen && <AccountLoginDialog returnTo="/games/shanghai-2026-playoffs" onClose={() => setLoginOpen(false)} />}
  </div>;
}
