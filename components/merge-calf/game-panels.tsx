import { useState, type ReactNode } from "react";
import Image from "next/image";
import { LogIn, RefreshCw, Sparkles, Trophy } from "lucide-react";
import { LEVEL_COLORS } from "@/lib/merge-calf/core/rules";
import { CHARACTER_LEVEL_MAP } from "@/lib/merge-calf/browser/characters";
import type { ScoreRecord, ScoreSubmitState } from "@/lib/merge-calf/browser/score-sync";
import type { MergeCalfLeaderboardResponse } from "@/lib/merge-calf/leaderboard-types";
import styles from "./merge-calf.module.css";

export function ScoreNotice({ submit, signedIn, onRetry, onLogin }: {
  submit: ScoreSubmitState; signedIn: boolean; onRetry: () => void; onLogin: () => void;
}) {
  let content: ReactNode = null;
  if (submit.status === "sending") content = "正在上传成绩…";
  else if (submit.status === "guest") content = <button type="button" className={styles.rankingInlineAction} onClick={onLogin}><LogIn size={11} />{signedIn ? "保存游客成绩" : "登录并保存成绩"}</button>;
  else if (submit.status === "error") content = <>{submit.error}{submit.retryable && <> <button type="button" className={styles.rankingInlineAction} onClick={onRetry}><RefreshCw size={11} />重试上传</button></>}</>;
  else if (submit.status === "done") content = `成绩已保存${submit.rank ? ` · 第 ${submit.rank} 名` : ""}${submit.improved ? " · 刷新纪录" : ""}`;
  return content ? <span className={styles.scoreNotice} role="status" data-testid="calf-score-status">{content}</span> : null;
}

function EmptyBoard({ title, detail, action }: { title: string; detail?: string; action?: ReactNode }) {
  return <div className={styles.rankingEmpty}>
    <span className={styles.trophyHalo}><Trophy size={26} strokeWidth={1.6} /></span>
    <strong>{title}</strong>
    {detail && <p>{detail}</p>}
    {action}
  </div>;
}

function BoardState({ board, loading, error, onRetry, onLogin }: {
  board: MergeCalfLeaderboardResponse | null;
  loading: boolean;
  error: string;
  onRetry: () => void;
  onLogin: () => void;
}) {
  if (!board && loading) return <EmptyBoard title="正在读取榜单…" />;
  if (!board || (error && !board.enabled)) {
    return <EmptyBoard title="榜单没读出来" detail={error || "网络似乎不太稳定。"}
      action={<button type="button" className={styles.rankingRetry} onClick={onRetry}><RefreshCw size={14} />重试</button>} />;
  }
  if (!board.enabled) return <EmptyBoard title="排行榜暂未开放" detail="等牛棚收拾好，成绩就能留在榜上了。" />;
  if (board.entries.length === 0) {
    return <EmptyBoard title="还没有人上榜" detail="登录后玩一局，你就是第一名。"
      action={!board.signedIn ? <button type="button" className={styles.rankingLogin} onClick={onLogin}><LogIn size={14} />登录上榜</button> : undefined} />;
  }
  return <ol className={styles.rankingList} aria-label="合成大牛崽最高分榜">
    {board.entries.map((entry) => <li key={`${entry.rank}-${entry.name}`} className={`${styles.rankingRow}${entry.viewer ? ` ${styles.rankingMe}` : ""}`} data-rank={entry.rank}>
      <span className={styles.rankingRank} data-medal={entry.rank <= 3 ? entry.rank : undefined}>{entry.rank}</span>
      <span className={styles.rankingAvatar}>{entry.avatarUrl
        ? <Image src={entry.avatarUrl} alt="" width={30} height={30} unoptimized />
        : <i aria-hidden="true">{Array.from(entry.name)[0] ?? "牛"}</i>}</span>
      <span className={styles.rankingWho}><b>{entry.name}</b><small>最高 Lv.{entry.highestLevel}</small></span>
      <strong className={styles.rankingPoints}>{entry.score}</strong>
    </li>)}
  </ol>;
}

function ScoreRecords({ records, error, onRemove }: { records: ScoreRecord[]; error: string; onRemove: (id: string) => void }) {
  const [confirming, setConfirming] = useState<string | null>(null);
  if (records.length === 0) return null;
  return <details className={styles.scoreRecords} data-testid="calf-score-records">
    <summary>管理未上传成绩（{records.length}）</summary>
    <p>可移除被拒绝或属于其他账号的本地记录。已保存的排行榜成绩不受影响。</p>
    {error && <p className={styles.recordError} role="alert">{error}</p>}
    <ul aria-label="未上传成绩记录">{records.map((record) => <li key={record.id} data-run-id={record.id}>
      <div className={styles.recordHeading}><strong>{record.score} 分</strong><time dateTime={new Date(record.createdAt).toISOString()}>{new Date(record.createdAt).toLocaleString("zh-CN", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })}</time></div>
      <span className={styles.recordReason}>{record.reason}</span>
      {record.removable && (confirming === record.id ? <div className={styles.recordConfirm}>
        <span>移除后不再补传这局成绩。</span>
        <div><button type="button" onClick={() => { onRemove(record.id); setConfirming(null); }}>确认移除</button><button type="button" onClick={() => setConfirming(null)}>取消</button></div>
      </div> : <button type="button" className={styles.recordRemove} onClick={() => setConfirming(record.id)}>移除记录</button>)}
    </li>)}</ul>
  </details>;
}

export function Leaderboard({ score, board, loading, error, submit, onRetry, onResubmit, onLogin, pending, storageWarning, records, recordError, onRemoveRecord }: {
  score: number;
  board: MergeCalfLeaderboardResponse | null;
  loading: boolean;
  error: string;
  submit: ScoreSubmitState;
  onRetry: () => void;
  onResubmit: () => void;
  onLogin: () => void;
  pending: number;
  storageWarning: string;
  records: ScoreRecord[];
  recordError: string;
  onRemoveRecord: (id: string) => void;
}) {
  const viewer = board?.viewer ?? null;
  return <>
    <div className={styles.rankingScroll} data-testid="calf-leaderboard">
      <ScoreRecords records={records} error={recordError} onRemove={onRemoveRecord} />
      {error && board?.enabled && <p className={styles.scoreNotice} role="status">{error} <button type="button" className={styles.rankingInlineAction} onClick={onRetry}>刷新榜单</button></p>}
      <BoardState board={board} loading={loading} error={error} onRetry={onRetry} onLogin={onLogin} />
    </div>
    <div className={styles.rankingFooter}>
      <div className={styles.rankingMine}><span>本局得分</span>
        <ScoreNotice submit={submit} signedIn={board?.signedIn ?? false} onRetry={onResubmit} onLogin={onLogin} />
        {submit.status === "idle" && (board?.signedIn ? <small>{viewer ? `最佳 ${viewer.score} 分 · 第 ${viewer.rank} 名 · 共 ${viewer.plays} 局` : "本局结束后自动上榜"}</small>
          : board?.enabled ? <button type="button" className={styles.rankingInlineAction} onClick={onLogin}>登录后保存成绩</button> : null)}
        {pending > 0 && <small data-testid="calf-pending-scores">待上传 {pending} 局 · {storageWarning ? "暂存于本页" : "已保存在此浏览器"}</small>}
        {storageWarning && <small role="alert">{storageWarning}</small>}
      </div><b>{score}</b>
    </div>
  </>;
}

export function Evolution({ highest }: { highest: number }) {
  return <><div className={styles.evolutionSummary}><Sparkles size={13} />本局最高 <b data-testid="calf-highest">{highest}</b> 级</div><ol className={styles.evolutionRoute} aria-label="11级牛崽进化路线">{LEVEL_COLORS.map((color, i) => {
    const level = i + 1;
    const character = CHARACTER_LEVEL_MAP.get(level);
    const label = `Lv${level} ${character?.name ?? "小牛崽"}`;
    return <li key={color} data-reached={level <= highest} aria-current={level === highest ? "step" : undefined} title={label} aria-label={label}>
      {character ? <span className={styles.evolutionPortrait} role="img" aria-label={character.name} style={{ backgroundImage: `url("${character.image}")` }} /> : <span className={styles.evolutionBall} style={{ background: color }}>{level}</span>}
      <span className={styles.evolutionLabel}>{label}</span>
    </li>;
  })}</ol></>;
}
