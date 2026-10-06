"use client";

import { useState } from "react";
import { CalendarClock, Save, Swords, Trophy } from "lucide-react";
import { ShanghaiTeamMark } from "@/components/shanghai-prediction-shared";
import { SHANGHAI_PLAYOFF_BRACKET, SHANGHAI_PLAYOFF_SEED_KEYS, type PlayoffMatchKey, type PlayoffSeedKey } from "@/lib/shanghai-playoff-bracket";
import type { PredictionStageStatus, PredictionTeam } from "@/lib/shanghai-prediction-types";

export type ShanghaiPlayoffAdminData = {
  predictionWindow: { openAt: string | null; lockAt: string | null; status: PredictionStageStatus };
  seedStatus: { ready: boolean; count: number };
  seeds: { slotKey: PlayoffSeedKey; team: PredictionTeam }[];
  qualifiedTeams: PredictionTeam[];
  matches: {
    matchKey: PlayoffMatchKey;
    actualTeamA: PredictionTeam | null;
    actualTeamB: PredictionTeam | null;
    actualWinner: PredictionTeam | null;
  }[];
};

function shanghaiInput(iso: string | null) {
  if (!iso) return "";
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(new Date(iso));
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}T${get("hour")}:${get("minute")}`;
}

export function ShanghaiPlayoffManager({ data, onReload }: { data: ShanghaiPlayoffAdminData; onReload: () => Promise<unknown> }) {
  const [seeds, setSeeds] = useState<Partial<Record<PlayoffSeedKey, string>>>(() => Object.fromEntries(data.seeds.map((item) => [item.slotKey, item.team.id])));
  const [openAt, setOpenAt] = useState(() => shanghaiInput(data.predictionWindow.openAt));
  const [lockAt, setLockAt] = useState(() => shanghaiInput(data.predictionWindow.lockAt));
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function post(body: object, key: string, success: string) {
    setBusy(key); setError(""); setMessage("");
    try {
      const response = await fetch("/api/manage/tournaments/shanghai-2026", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "保存失败。");
      setMessage(success); await onReload();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "保存失败。"); }
    finally { setBusy(""); }
  }

  function setSeed(slotKey: PlayoffSeedKey, teamId: string) {
    setSeeds((current) => {
      const next = { ...current };
      const duplicate = SHANGHAI_PLAYOFF_SEED_KEYS.find((key) => key !== slotKey && next[key] === teamId);
      if (duplicate) next[duplicate] = next[slotKey];
      next[slotKey] = teamId;
      return next;
    });
  }

  const seedReady = SHANGHAI_PLAYOFF_SEED_KEYS.every((key) => seeds[key]) && new Set(Object.values(seeds)).size === 8;

  return <section className="sh-manager-section sh-playoff-manager">
    <header><Swords size={20} /><div><h2>淘汰赛</h2><p>配置一次完整 Bracket 的首轮对阵、预测窗口，并按实际比赛逐场确认胜者。</p></div></header>

    <section>
      <header><div><h3>淘汰赛首轮对阵</h3><p>当前：{data.seedStatus.ready ? "已配置" : `未配置（${data.seedStatus.count} / 8）`}</p></div></header>
      {data.qualifiedTeams.length !== 8 ? <p className="sh-manager-empty">小组赛当前产生 {data.qualifiedTeams.length} / 8 支晋级队伍，集齐后才能确认对阵。</p>
        : <div className="sh-playoff-manager-seeds">{[["T1", "T2"], ["T3", "T4"], ["T5", "T6"], ["T7", "T8"]].map((pair, index) => <fieldset key={index} disabled={Boolean(busy)}><legend>WB{index + 1}</legend>{pair.map((key) => <label key={key}>{key}<select required value={seeds[key as PlayoffSeedKey] ?? ""} onChange={(event) => setSeed(key as PlayoffSeedKey, event.target.value)}><option value="">请选择</option>{data.qualifiedTeams.map((item) => <option value={item.id} key={item.id}>{item.shortName} · {item.name}</option>)}</select></label>)}</fieldset>)}</div>}
      <div className="sh-manager-actions"><button type="button" disabled={!seedReady || Boolean(busy)} onClick={() => void post({ action: "playoff-seeds", seeds }, "seeds", "淘汰赛首轮对阵已确认")}><Save size={16} />{busy === "seeds" ? "正在保存…" : "确认淘汰赛对阵"}</button></div>
    </section>

    <section>
      <header><CalendarClock size={18} /><div><h3>预测窗口</h3><p>quarterfinal 窗口统一控制整张淘汰赛预测；锁盘后不能重新开放。</p></div></header>
      <div className="sh-playoff-manager-window"><label>开放时间<input type="datetime-local" value={openAt} onChange={(event) => setOpenAt(event.target.value)} /></label><label>截止时间<input type="datetime-local" value={lockAt} onChange={(event) => setLockAt(event.target.value)} /></label></div>
      <div className="sh-manager-actions"><button type="button" disabled={!openAt || !lockAt || Boolean(busy)} onClick={() => void post({ action: "stage-window", stage: "quarterfinal", predictionOpenAt: `${openAt}:00+08:00`, predictionLockAt: `${lockAt}:00+08:00` }, "window", "淘汰赛预测窗口已保存")}><Save size={16} />{busy === "window" ? "正在保存…" : "保存预测窗口"}</button></div>
    </section>

    <section>
      <header><Trophy size={18} /><div><h3>实际淘汰赛赛果</h3><p>首轮比赛结束后可在预测开放期间录入赛果，用户仍可修改预测；其余场次须在锁盘后录入。胜者必须人工确认。</p></div></header>
      <div className="sh-playoff-manager-results">{SHANGHAI_PLAYOFF_BRACKET.map((definition) => {
        const match = data.matches.find((item) => item.matchKey === definition.matchKey);
        const ready = Boolean(match?.actualTeamA && match.actualTeamB);
        const state = match?.actualWinner ? "is-complete" : ready ? "is-ready" : "is-waiting";
        return <article className={state} key={definition.matchKey}>
          <header><div><strong>{definition.label}</strong><small>{definition.matchKey}</small></div><span>{match?.actualWinner ? "已录入" : ready ? "下一场可录" : "等待前序"}</span></header>
          {ready ? <div>{[match!.actualTeamA!, match!.actualTeamB!].map((item) => <button type="button" disabled={Boolean(busy)} className={match?.actualWinner?.id === item.id ? "is-selected" : undefined} onClick={() => void post({ action: "playoff-match-result", matchKey: definition.matchKey, winnerTeamId: item.id }, `result-${definition.matchKey}`, `${definition.matchKey} 实际胜者已保存`)} key={item.id}><ShanghaiTeamMark team={item} size={30} /><span>{item.shortName} 晋级</span></button>)}</div>
            : <p>等待前序赛果</p>}
        </article>;
      })}</div>
    </section>
    {message && <p className="sh-manager-message">{message}</p>}
    {error && <p className="account-error" role="alert">{error}</p>}
  </section>;
}
