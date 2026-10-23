"use client";

import Link from "next/link";
import { ArrowLeft, Pause, Play, RotateCcw, X, CircleHelp } from "lucide-react";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { LEVEL_COLORS, RULES } from "@/lib/merge-calf/core/rules";
import type { Hud } from "@/lib/merge-calf/core/session";
import type { GameRuntime } from "@/lib/merge-calf/browser/runtime";
import styles from "./merge-calf.module.css";

export function MergeCalfGame() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const runtime = useRef<GameRuntime | null>(null);
  const autoplay = useRef(false);
  const [generation, setGeneration] = useState(0);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [view, setView] = useState<{ hud: Hud | null; seed: string; error: boolean }>({ hud: null, seed: "", error: false });
  useEffect(() => {
    let cancelled = false;
    let game: GameRuntime | undefined;
    let seed = "";
    void import("@/lib/merge-calf/browser/runtime").then(({ createRuntime }) => {
      if (cancelled || !canvas.current) return;
      seed = crypto.getRandomValues(new Uint32Array(4)).join("-");
      game = createRuntime(canvas.current, seed, (hud) => {
        if (!cancelled) setView({ hud, seed, error: false });
      }, () => { if (!cancelled) setView((current) => ({ ...current, error: true })); });
      runtime.current = game;
      if (autoplay.current) { autoplay.current = false; game.play(); }
    }).catch(() => { if (!cancelled) setView({ hud: null, seed, error: true }); });
    return () => { cancelled = true; game?.dispose(); if (runtime.current === game) runtime.current = null; };
  }, [generation]);

  const { hud, error, seed } = view;
  function restart() {
    runtime.current?.dispose(); runtime.current = null;
    autoplay.current = true;
    setView({ hud: null, seed: "", error: false }); setGeneration((value) => value + 1);
  }
  function openRules() {
    runtime.current?.pause();
    setRulesOpen(true);
  }
  const overlay = error || !hud || hud.status !== "running";
  const ended = hud?.status === "ended";
  const paused = hud?.status === "paused";
  return <div className={styles.page}>
    <div className={styles.toybox}>
      <header className={styles.topbar}>
        <Link href="/" className={styles.iconButton} aria-label="返回网站" title="返回网站"><ArrowLeft size={20} /></Link>
        <div className={styles.title}><h1>合成大牛崽</h1><span>牛崽玩具箱</span></div>
        <button className={styles.iconButton} type="button" aria-label="暂停" title="暂停" disabled={!hud || error || hud.status !== "running" || rulesOpen} onClick={() => runtime.current?.pause()}><Pause size={19} /></button>
      </header>
      <section className={styles.hud} aria-label="本局信息">
        <div className={styles.score}><span>本局得分</span><strong data-testid="calf-score">{hud?.score ?? 0}</strong></div>
        <div className={styles.preview}><span>下一只</span><b style={{ background: LEVEL_COLORS[(hud?.next ?? 1) - 1] }}>{hud?.next ?? "·"}</b></div>
      </section>
      <section className={styles.board} aria-label="合成大牛崽游戏">
        <div className={styles.playArea}>
          <canvas ref={canvas} className={styles.canvas} width={480} height={720} tabIndex={0} aria-label="游戏棋盘：左右移动瞄准，点击或松手投放；方向键瞄准，空格投放，P暂停">
            需要支持 Canvas 的浏览器才能游玩。
          </canvas>
          {overlay && <div className={`${styles.overlay}${paused ? ` ${styles.paused}` : ""}`}>
            <div className={styles.stateCard} role="region" aria-label={ended ? "本局结束" : paused ? "游戏已暂停" : "游戏开始"}>
              {ended ? <span className={styles.kicker}>这一局，收获满满</span> : <div className={styles.toyMark} aria-hidden="true"><i>1</i><i>1</i><i>2</i></div>}
              <h2>{error ? "稍等，游戏开小差了" : !hud ? "正在打开玩具箱…" : ended ? "牛棚装满啦" : paused ? "歇一会儿" : "碰一碰，就长大"}</h2>
              {ended ? <><strong className={styles.finalScore}>{hud.score}<small>分</small></strong><p className={styles.highest}>本局最高 <b>{hud.highest}</b> 级</p></>
                : <p>{error ? "重新打开，再试一次吧。" : paused ? "你的圆球都在，准备好再继续。" : "左右瞄准，松手投放\n把相同数字合成更大的一只。"}</p>}
              {error || ended ? <button className={styles.primaryButton} onClick={restart}><RotateCcw size={17} />{error ? "重新加载" : "再来一局"}</button>
                : hud && <button className={styles.primaryButton} onClick={() => runtime.current?.play()}><Play size={17} fill="currentColor" />{paused ? "继续游戏" : "开始游戏"}</button>}
              {paused && !error && <button className={styles.quietButton} onClick={restart}><RotateCcw size={14} />重新开始</button>}
            </div>
          </div>}
        </div>
      </section>
      <footer className={styles.bottomBar}>
        <LevelStrip />
        <div className={styles.bottomLine}><span role="status">{hud?.warning && !ended ? "小心，圆球快满啦" : "一只一只，慢慢长大"}</span><button className={styles.rulesButton} onClick={openRules}><CircleHelp size={15} />规则</button></div>
      </footer>
    </div>
    {rulesOpen && <RulesDialog seed={seed} onClose={() => setRulesOpen(false)} />}
  </div>;
}

function LevelStrip() {
  return <ol className={styles.levels} aria-label="11级合成顺序">{LEVEL_COLORS.map((color, i) => <li key={color} style={{ "--level-color": color } as CSSProperties}>{i + 1}</li>)}</ol>;
}

function RulesDialog({ seed, onClose }: { seed: string; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    const overflow = document.body.style.overflow;
    element?.showModal();
    document.body.style.overflow = "hidden";
    return () => { element?.close(); document.body.style.overflow = overflow; };
  }, []);
  return <dialog ref={dialog} className={styles.rulesDialog} aria-labelledby="calf-rules-title" onCancel={(event) => { event.preventDefault(); onClose(); }} onClick={(event) => { if (event.target === event.currentTarget) { const rect = event.currentTarget.getBoundingClientRect(); if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) onClose(); } }}>
    <header><div><span className={styles.kicker}>HOW TO PLAY</span><h2 id="calf-rules-title">小圆球的长大指南</h2></div><button className={styles.iconButton} aria-label="关闭规则" onClick={onClose}><X size={19} /></button></header>
    <LevelStrip />
    <ol className={styles.instructions}>
      <li><strong>瞄准，再松手</strong><p>左右移动选择落点，点击或拖动后松手投放，每次间隔至少400毫秒。</p></li>
      <li><strong>相同数字，碰一碰</strong><p>两个相同等级碰撞，合成更大一级并加分。11级留在场内，继续挑战。</p></li>
      <li><strong>别让牛棚太拥挤</strong><p>新圆球有1秒出生豁免；之后任一圆球持续越过警戒线2秒，本局结束。</p></li>
    </ol>
    <p className={styles.ruleNote}>打开规则或离开窗口会暂停。关闭规则后，请点击「继续游戏」。</p>
    <details className={styles.details}><summary>计分与原型信息</summary><p>合成至k级加 k×(k−1)÷2 分，仅合并计分。成绩只在本局保留，不保存本机最佳，无排行榜或奖励。</p><p>当前为11级程序占位圆球，无音效。键盘：← → 瞄准，空格 / Enter 投放，P 暂停。</p><p>规则 {RULES.version}<br />种子 {seed || "准备中"}</p></details>
    <button className={styles.primaryButton} onClick={onClose}>知道了</button>
  </dialog>;
}
