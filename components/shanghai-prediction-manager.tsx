"use client";

import { useCallback, useEffect, useState } from "react";
import { CalendarDays, CheckCircle2, Clock3, ListOrdered, Plus, Save, Send, Trash2, Trophy } from "lucide-react";
import { ShanghaiPlayoffManager, type ShanghaiPlayoffAdminData } from "@/components/shanghai-playoff-manager";
import type { GroupResult, PredictionGroup, PredictionTeam, TournamentMatch, TournamentMatchStatus, TournamentPhase } from "@/lib/shanghai-prediction-types";

type AdminData = {
  tournament: { status: string; phase: TournamentPhase; predictionLockAt: string | null; updatedBy: string | null };
  groups: PredictionGroup[];
  matches: TournamentMatch[];
  availableTeams: PredictionTeam[];
  results: GroupResult[];
  participantCount: number;
  playoffs: ShanghaiPlayoffAdminData;
};

type ScheduleDraft = {
  id: string;
  stage: string;
  startsAt: string;
  timeTbd: boolean;
  status: TournamentMatchStatus;
  teamAScore: string;
  teamBScore: string;
  teamAId: string;
  teamBId: string;
  bestOf: 1 | 3 | 5;
};

function shanghaiInput(iso: string | null) {
  if (!iso) return "";
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(new Date(iso));
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}T${get("hour")}:${get("minute")}`;
}

export function ShanghaiPredictionManager() {
  const [data, setData] = useState<AdminData | null>(null);
  const [lockAt, setLockAt] = useState("");
  const [assignments, setAssignments] = useState<Record<string, string[]>>({});
  const [scheduleDrafts, setScheduleDrafts] = useState<ScheduleDraft[]>([]);
  const [resultDrafts, setResultDrafts] = useState<Record<string, [string, string]>>({});
  const [standingDrafts, setStandingDrafts] = useState<Record<string, string[]>>({});
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(() => {
    return fetch("/api/manage/tournaments/shanghai-2026", { cache: "no-store" }).then(async (response) => {
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "赛事配置无法读取。");
      return payload as AdminData;
    }).then((next) => {
      setData(next);
      setLockAt(shanghaiInput(next.tournament.predictionLockAt));
      setAssignments(Object.fromEntries(next.groups.map((group) => [group.id, [...group.teams.map((team) => team.id), "", "", "", ""].slice(0, 4)])));
      setScheduleDrafts((next.matches ?? []).map((match) => ({
        id: match.id,
        stage: match.stage,
        startsAt: shanghaiInput(match.startsAt),
        timeTbd: match.startsAt === null,
        status: match.status,
        teamAScore: match.teamAScore?.toString() ?? "",
        teamBScore: match.teamBScore?.toString() ?? "",
        teamAId: match.teamA?.id ?? "",
        teamBId: match.teamB?.id ?? "",
        bestOf: match.bestOf,
      })));
      setResultDrafts(Object.fromEntries(next.groups.map((group) => {
        const result = next.results.find((item) => item.groupId === group.id);
        return [group.id, result ? [result.undefeatedQualifiedTeamId, result.secondQualifiedTeamId] : ["", ""]];
      })));
      setStandingDrafts(Object.fromEntries(next.groups.map((group) => {
        const ranked = [...(group.standings ?? [])].sort((a, b) => a.position - b.position).map((item) => item.teamId);
        return [group.id, ranked.length === 4 ? ranked : group.teams.map((team) => team.id)];
      })));
    });
  }, []);

  useEffect(() => { void load().catch((cause) => setError(cause instanceof Error ? cause.message : "赛事配置无法读取。")); }, [load]);

  function assignTeam(groupId: string, slot: number, teamId: string) {
    setAssignments((current) => {
      const previousTeamId = current[groupId]?.[slot] ?? "";
      const next = Object.fromEntries(Object.entries(current).map(([id, teamIds]) => [id, [...teamIds]]));
      if (teamId) {
        for (const [otherGroupId, teamIds] of Object.entries(next)) {
          const otherSlot = teamIds.findIndex((value) => value === teamId);
          if (otherSlot >= 0 && (otherGroupId !== groupId || otherSlot !== slot)) {
            next[otherGroupId][otherSlot] = previousTeamId;
            break;
          }
        }
      }
      next[groupId][slot] = teamId;
      return next;
    });
  }

  function updateSchedule(id: string, patch: Partial<ScheduleDraft>) {
    setScheduleDrafts((current) => current.map((match) => match.id === id ? { ...match, ...patch } : match));
  }

  function rankTeam(groupId: string, slot: number, teamId: string) {
    setStandingDrafts((current) => {
      const next = [...(current[groupId] ?? [])];
      const previous = next[slot];
      const otherSlot = next.indexOf(teamId);
      if (otherSlot >= 0) next[otherSlot] = previous;
      next[slot] = teamId;
      return { ...current, [groupId]: next };
    });
  }

  function addScheduleNode() {
    setScheduleDrafts((current) => [...current, {
      id: `match-${crypto.randomUUID()}`,
      stage: "小组赛",
      startsAt: "",
      timeTbd: true,
      status: "scheduled",
      teamAScore: "",
      teamBScore: "",
      teamAId: "",
      teamBId: "",
      bestOf: 3,
    }]);
  }

  async function post(body: object, key: string, success: string) {
    setBusy(key); setError(""); setMessage("");
    try {
      const response = await fetch("/api/manage/tournaments/shanghai-2026", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "保存失败。");
      setMessage(success); await load();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "保存失败。"); }
    finally { setBusy(""); }
  }

  if (!data) return <div className="sh-manager" role="status">{error || "正在读取赛事配置…"}</div>;
  const canEnterResults = data.tournament.phase === "locked" || data.tournament.phase === "completed";

  return <div className="sh-manager">
    <section className="sh-manager-status"><div><span>当前状态</span><strong>{data.tournament.status === "published" ? "已发布" : "草稿"}</strong></div><div><span>参与人数</span><strong>{data.participantCount}</strong></div><div><span>最后修改</span><strong>{data.tournament.updatedBy || "迁移初始化"}</strong></div></section>
    <form onSubmit={(event) => { event.preventDefault(); void post({ action: "schedule", matches: scheduleDrafts.map(({ timeTbd, ...match }) => ({
      ...match,
      startsAt: timeTbd ? null : `${match.startsAt}:00+08:00`,
      teamAScore: match.teamAScore === "" ? null : Number(match.teamAScore),
      teamBScore: match.teamBScore === "" ? null : Number(match.teamBScore),
      teamAId: match.teamAId || null,
      teamBId: match.teamBId || null,
    })) }, "schedule", "赛程已保存"); }}>
      <section className="sh-manager-section">
        <header><CalendarDays size={20} /><div><h2>赛程维护</h2><p>按北京时间维护比赛节点；前台会按开赛时间排序并横向展示。</p></div></header>
        <div className="sh-manager-schedule">{scheduleDrafts.map((match, index) => <fieldset key={match.id}>
          <legend>节点 {index + 1}</legend>
          <label>阶段<input required maxLength={40} value={match.stage} onChange={(event) => updateSchedule(match.id, { stage: event.target.value })} /></label>
          <label>比赛时间<input type="datetime-local" required={!match.timeTbd} disabled={match.timeTbd} value={match.startsAt} onChange={(event) => updateSchedule(match.id, { startsAt: event.target.value })} /></label>
          <label className="sh-manager-time-tbd"><input type="checkbox" checked={match.timeTbd} onChange={(event) => updateSchedule(match.id, { timeTbd: event.target.checked })} />时间待定</label>
          <label>比赛状态<select value={match.status} onChange={(event) => {
            const status = event.target.value as TournamentMatchStatus;
            updateSchedule(match.id, { status, ...(status === "scheduled" || status === "cancelled" ? { teamAScore: "", teamBScore: "" } : {}) });
          }}><option value="scheduled">未开始</option><option value="live">进行中</option><option value="completed">已结束</option><option value="cancelled">已取消</option></select></label>
          <label>队伍 A<select value={match.teamAId} onChange={(event) => updateSchedule(match.id, { teamAId: event.target.value })}><option value="">待定</option>{data.availableTeams.map((team) => <option key={team.id} value={team.id} disabled={match.teamBId === team.id}>{team.shortName} · {team.name}</option>)}</select></label>
          <label>队伍 B<select value={match.teamBId} onChange={(event) => updateSchedule(match.id, { teamBId: event.target.value })}><option value="">待定</option>{data.availableTeams.map((team) => <option key={team.id} value={team.id} disabled={match.teamAId === team.id}>{team.shortName} · {team.name}</option>)}</select></label>
          <label>赛制<select value={match.bestOf} onChange={(event) => updateSchedule(match.id, { bestOf: Number(event.target.value) as 1 | 3 | 5 })}><option value={1}>BO1</option><option value={3}>BO3</option><option value={5}>BO5</option></select></label>
          <label>A 队比分<input type="number" min={0} max={(match.bestOf + 1) / 2} required={match.status === "completed"} disabled={!match.teamAId || !match.teamBId || match.status === "scheduled" || match.status === "cancelled"} value={match.teamAScore} onChange={(event) => updateSchedule(match.id, { teamAScore: event.target.value })} /></label>
          <label>B 队比分<input type="number" min={0} max={(match.bestOf + 1) / 2} required={match.status === "completed"} disabled={!match.teamAId || !match.teamBId || match.status === "scheduled" || match.status === "cancelled"} value={match.teamBScore} onChange={(event) => updateSchedule(match.id, { teamBScore: event.target.value })} /></label>
          <button className="is-remove" type="button" disabled={Boolean(busy)} onClick={() => setScheduleDrafts((current) => current.filter((item) => item.id !== match.id))}><Trash2 size={15} />删除节点</button>
        </fieldset>)}</div>
        {!scheduleDrafts.length && <p className="sh-manager-empty">尚未配置赛程，前台不会显示赛程模块。</p>}
        <div className="sh-manager-actions"><button type="button" disabled={Boolean(busy) || scheduleDrafts.length >= 128} onClick={addScheduleNode}><Plus size={17} />新增节点</button><button type="submit" disabled={Boolean(busy)}><Save size={17} />{busy === "schedule" ? "正在保存…" : "保存赛程"}</button></div>
      </section>
    </form>
    <form onSubmit={(event) => { event.preventDefault(); void post({ action: "configure", predictionLockAt: `${lockAt}:00+08:00`, groups: data.groups.map((group) => ({ groupId: group.id, teamIds: assignments[group.id] })) }, "config", "赛事配置已保存"); }}>
      <section className="sh-manager-section">
        <header><Clock3 size={20} /><div><h2>分组与截止时间</h2><p>时间按 Asia/Shanghai（UTC+8）保存。已有预测后只能调整截止时间。</p></div></header>
        <label className="sh-manager-lock">预测截止时间<input type="datetime-local" required value={lockAt} onChange={(event) => setLockAt(event.target.value)} /></label>
        <div className="sh-manager-groups">{data.groups.map((group) => <fieldset key={group.id}><legend>{group.name} 组</legend>{[0,1,2,3].map((slot) => <label key={slot}>队伍 {slot + 1}<select required value={assignments[group.id]?.[slot] || ""} onChange={(event) => assignTeam(group.id, slot, event.target.value)}><option value="">请选择</option>{data.availableTeams.map((team) => <option key={team.id} value={team.id}>{team.shortName} · {team.name}</option>)}</select></label>)}</fieldset>)}</div>
        <div className="sh-manager-actions"><button type="submit" disabled={Boolean(busy)}><Save size={17} />{busy === "config" ? "正在保存…" : "保存配置"}</button>{data.tournament.status !== "published" && <button type="button" disabled={Boolean(busy)} onClick={() => { if (window.confirm("发布后用户即可开始预测，确认发布？")) void post({ action: "publish" }, "publish", "预测活动已发布"); }}><Send size={17} />{busy === "publish" ? "正在发布…" : "发布预测"}</button>}</div>
      </section>
    </form>

    <section className="sh-manager-section">
      <header><ListOrdered size={20} /><div><h2>小组实时排名</h2><p>按比赛实时战绩手工调整；保存后会立即显示在前台对应小组标题右侧。</p></div></header>
      <div className="sh-manager-standings">{data.groups.map((group) => {
        const ranking = standingDrafts[group.id] ?? [];
        return <fieldset key={group.id} disabled={Boolean(busy)}><legend>{group.name} 组</legend>
          {[0, 1, 2, 3].map((slot) => <label key={slot}>第 {slot + 1} 名<select required value={ranking[slot] ?? ""} onChange={(event) => rankTeam(group.id, slot, event.target.value)}>{group.teams.map((team) => <option key={team.id} value={team.id}>{team.shortName} · {team.name}</option>)}</select></label>)}
          <button type="button" disabled={ranking.length !== 4 || new Set(ranking).size !== 4 || Boolean(busy)} onClick={() => void post({ action: "standings", groupId: group.id, teamIds: ranking }, `standings-${group.id}`, `${group.name} 组实时排名已保存`)}><Save size={15} />{busy === `standings-${group.id}` ? "正在保存…" : "保存排名"}</button>
        </fieldset>;
      })}</div>
    </section>

    <section className="sh-manager-section">
      <header><Trophy size={20} /><div><h2>小组赛果</h2><p>{canEnterResults ? "选择每组 2-0 和另一支晋级队伍；修正后用户积分会自动重算。" : "预测截止后才能录入赛果。"}</p></div></header>
      <div className="sh-manager-results">{data.groups.map((group) => {
        const draft = resultDrafts[group.id] || ["", ""];
        return <fieldset key={group.id} disabled={!canEnterResults || Boolean(busy)}><legend>{group.name} 组</legend><label>2-0 全胜<select value={draft[0]} onChange={(event) => setResultDrafts((current) => ({ ...current, [group.id]: [event.target.value, draft[1]] }))}><option value="">请选择</option>{group.teams.map((team) => <option value={team.id} key={team.id} disabled={draft[1] === team.id}>{team.shortName}</option>)}</select></label><label>另一支晋级<select value={draft[1]} onChange={(event) => setResultDrafts((current) => ({ ...current, [group.id]: [draft[0], event.target.value] }))}><option value="">请选择</option>{group.teams.map((team) => <option value={team.id} key={team.id} disabled={draft[0] === team.id}>{team.shortName}</option>)}</select></label><button type="button" disabled={!canEnterResults || !draft[0] || !draft[1] || Boolean(busy)} onClick={() => void post({ action: "result", groupId: group.id, undefeatedTeamId: draft[0], secondTeamId: draft[1] }, `result-${group.id}`, `${group.name} 组赛果已保存`)}><Save size={15} />保存赛果</button></fieldset>;
      })}</div>
    </section>
    <ShanghaiPlayoffManager key={JSON.stringify([data.playoffs.seeds, data.playoffs.predictionWindow])} data={data.playoffs} onReload={load} />
    {message && <p className="sh-manager-message"><CheckCircle2 size={17} />{message}</p>}
    {error && <p className="account-error" role="alert">{error}</p>}
  </div>;
}
