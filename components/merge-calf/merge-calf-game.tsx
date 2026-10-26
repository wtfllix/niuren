"use client";

import Link from "next/link";
import { ArrowLeft, Bomb, Pause, Play, RotateCcw, X, CircleHelp, Trophy, BookOpen, Music2, Flag } from "lucide-react";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import { CLEAR_RULES, LEVEL_COLORS } from "@/lib/merge-calf/core/rules";
import { CHARACTER_LEVEL_MAP } from "@/lib/merge-calf/browser/characters";
import { DEFAULT_PROFILE, PROFILES, type ProfileId } from "@/lib/merge-calf/core/profiles";
import type { Hud } from "@/lib/merge-calf/core/session";
import type { GameRuntime } from "@/lib/merge-calf/browser/runtime";
import { ScoreOutbox } from "@/lib/merge-calf/browser/score-outbox";
import { INITIAL_SCORE_SYNC, ScoreSync } from "@/lib/merge-calf/browser/score-sync";
import { AccountLoginDialog } from "@/components/account-controls";
import { GameMusic, type GameMusicHandle } from "./game-music";
import { Evolution, Leaderboard, ScoreNotice } from "./game-panels";
import styles from "./merge-calf.module.css";

const NARROW_QUERY = "(max-width: 1279px), (max-height: 659px)";
function subscribeLayout(onChange: () => void) { const query = window.matchMedia(NARROW_QUERY); query.addEventListener("change", onChange); return () => query.removeEventListener("change", onChange); }
export function MergeCalfGame({ experiments = false, initialProfile = DEFAULT_PROFILE.id, initialSeed = "" }: { experiments?: boolean; initialProfile?: ProfileId; initialSeed?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const comboCanvas = useRef<HTMLCanvasElement>(null);
  const music = useRef<GameMusicHandle>(null);
  const panelRefs = useRef<Partial<Record<"ranking" | "evolution" | "music", HTMLElement | null>>>({});
  const lastPanelTrigger = useRef<HTMLButtonElement | null>(null);
  const narrow = useSyncExternalStore(subscribeLayout, () => window.matchMedia(NARROW_QUERY).matches, () => true);
  const [panel, setPanel] = useState<"ranking" | "evolution" | "music" | null>(null);
  const runtime = useRef<GameRuntime | null>(null);
  const autoplay = useRef(false);
  const [generation, setGeneration] = useState(0);
  const [experiment, setExperiment] = useState({ id: experiments ? initialProfile : DEFAULT_PROFILE.id, seed: experiments ? initialSeed : "" });
  const [seedDraft, setSeedDraft] = useState(initialSeed);
  const profile = PROFILES[experiment.id];
  const [rulesOpen, setRulesOpen] = useState(false);
  const [effects, setEffects] = useState(true);
  const [sound, setSound] = useState(true);
  const soundRef = useRef(true);
  const [reducedMotion, setReducedMotion] = useState(false);
  const effectsRef = useRef(true);
  const [view, setView] = useState<{ hud: Hud | null; seed: string; error: boolean }>({ hud: null, seed: "", error: false });
  const [scoreState, setScoreState] = useState(INITIAL_SCORE_SYNC);
  const [loginOpen, setLoginOpen] = useState(false);
  const [confirmFinish, setConfirmFinish] = useState(false);
  const [introOpen, setIntroOpen] = useState(true);
  const scoreSync = useRef<ScoreSync | null>(null);
  const submittedRun = useRef("");
  const { board, loading: boardLoading, boardError, submit, pending, storageWarning, records, recordError } = scoreState;

  useEffect(() => {
    let storage: Storage | null = null;
    try { storage = window.localStorage; } catch { /* Private mode can deny storage. */ }
    const sync = new ScoreSync(new ScoreOutbox(storage), setScoreState);
    scoreSync.current = sync;
    const refresh = () => { if (!document.hidden) void sync.sync(); };
    const changed = () => sync.reload();
    window.addEventListener("online", refresh);
    window.addEventListener("focus", refresh);
    window.addEventListener("storage", changed);
    document.addEventListener("visibilitychange", refresh);
    void sync.sync();
    return () => {
      sync.dispose(); if (scoreSync.current === sync) scoreSync.current = null;
      window.removeEventListener("online", refresh);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("storage", changed);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);
  const refreshBoard = useCallback(() => { void scoreSync.current?.sync(); }, []);
  function retryScores() { void scoreSync.current?.sync(true); }
  function loginForScores() {
    runtime.current?.pause();
    scoreSync.current?.authorizeGuests();
    if (!board?.signedIn) setLoginOpen(true);
  }
  useEffect(() => {
    let cancelled = false;
    let game: GameRuntime | undefined;
    let seed = "";
    void import("@/lib/merge-calf/browser/runtime").then(({ createRuntime }) => {
      if (cancelled || !canvas.current) return;
      seed = experiment.seed || (experiments ? new URLSearchParams(window.location.search).get("seed") : "") || crypto.getRandomValues(new Uint32Array(4)).join("-");
      setSeedDraft(seed);
      if (experiments) {
        const url = new URL(window.location.href);
        url.searchParams.set("profile", experiment.id); url.searchParams.set("seed", seed);
        window.history.replaceState(window.history.state, "", url);
      }
      game = createRuntime(canvas.current, seed, (hud) => {
        if (!cancelled) setView({ hud, seed, error: false });
      }, () => { if (!cancelled) setView((current) => ({ ...current, error: true })); }, {
        effects: effectsRef.current,
        sound: soundRef.current,
        profile: PROFILES[experiment.id],
        comboCanvas: comboCanvas.current ?? undefined,
      });
      runtime.current = game;
      if (!cancelled) { setEffects(game.effectsEnabled()); setReducedMotion(game.reducedMotion()); }
      if (autoplay.current) { autoplay.current = false; game.play(); }
    }).catch(() => { if (!cancelled) setView({ hud: null, seed: "", error: true }); });
    return () => { cancelled = true; game?.dispose(); if (runtime.current === game) runtime.current = null; };
  }, [generation, experiment, experiments]);

  useEffect(() => {
    if (!narrow || !panel) return;
    const element = panelRefs.current[panel]; if (!element) return;
    const overflow = document.body.style.overflow; document.body.style.overflow = "hidden";
    element.querySelector<HTMLButtonElement>("button")?.focus();
    function key(event: KeyboardEvent) {
      if (event.key === "Escape") { event.preventDefault(); setPanel(null); }
      if (event.key !== "Tab") return;
      const items = Array.from(element!.querySelectorAll<HTMLElement>('button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), iframe')).filter((item) => item.getClientRects().length > 0);
      const first = items[0], last = items.at(-1);
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    }
    document.addEventListener("keydown", key);
    return () => { document.body.style.overflow = overflow; document.removeEventListener("keydown", key); lastPanelTrigger.current?.focus(); };
  }, [narrow, panel]);
  function openPanel(next: "ranking" | "evolution" | "music", trigger: HTMLButtonElement) { runtime.current?.pause(); lastPanelTrigger.current = trigger; setPanel(next); if (next === "ranking") void refreshBoard(); }
  function retryBoard() { refreshBoard(); }
  const { hud, error, seed } = view;
  const nextCharacter = CHARACTER_LEVEL_MAP.get(hud?.next ?? 0);
  const nextStyle = nextCharacter
    ? { backgroundImage: `url("${nextCharacter.image}")`, backgroundSize: "contain", backgroundPosition: "center", backgroundRepeat: "no-repeat" }
    : { background: LEVEL_COLORS[(hud?.next ?? 1) - 1] };
  const clear = hud?.clear;
  const running = hud?.status === "running";
  const armed = clear?.armed === true;
  const inFlight = clear?.inFlight === true;
  const hasClear = (clear?.available ?? 0) > 0;
  const maxed = clear?.maxed === true;
  const price = clear?.nextPrice ?? null;
  const canBuy = clear?.canBuy === true && running && !error;
  const toolDisabled = !running || Boolean(error) || inFlight || (!hasClear && !canBuy);
  const priceLabel = price === null ? "" : `${price}分`;
  const toolLabel = !hud ? "载入中…" : armed ? "炸弹已就绪" : inFlight ? "炸弹下落中" : hasClear ? "范围清除" : maxed ? "清除已用完" : `购买 · ${priceLabel}`;
  const toolSub = !hud ? "稍等" : armed ? "1 次" : inFlight ? "等待引爆" : hasClear ? "1 次" : maxed ? "3 次已购" : canBuy ? "" : running ? "分数不足" : "未开始";

  useEffect(() => {
    if (hud?.status !== "ended") return;
    const run = runtime.current?.summary();
    if (!run || run.score <= 0 || submittedRun.current === run.runId) return;
    submittedRun.current = run.runId;
    scoreSync.current?.add(run);
  }, [hud?.status]);

  function restart() {
    music.current?.startFromGame();
    runtime.current?.dispose(); runtime.current = null;
    autoplay.current = true;
    scoreSync.current?.resetDisplay();
    setConfirmFinish(false);
    setExperiment((current) => ({ ...current, seed: crypto.getRandomValues(new Uint32Array(4)).join("-") }));
    setView({ hud: null, seed: "", error: false }); setGeneration((value) => value + 1);
  }
  function startExperiment(id: ProfileId, nextSeed: string) {
    music.current?.startFromGame();
    runtime.current?.dispose(); runtime.current = null;
    autoplay.current = true; setRulesOpen(false);
    scoreSync.current?.resetDisplay();
    setConfirmFinish(false);
    const stableSeed = nextSeed.trim().slice(0, 128) || seed;
    setExperiment({ id, seed: stableSeed });
    setView({ hud: null, seed: "", error: false }); setGeneration((value) => value + 1);
    const url = new URL(window.location.href);
    url.searchParams.set("profile", id); url.searchParams.set("seed", stableSeed);
    window.history.replaceState(window.history.state, "", url);
  }
  function openRules() {
    runtime.current?.pause();
    setRulesOpen(true);
  }
  function play() {
    setConfirmFinish(false);
    runtime.current?.play();
    music.current?.startFromGame();
  }
  function startFromIntro() {
    music.current?.startFromGame();
    autoplay.current = true;
    setIntroOpen(false);
  }
  function finishGame() {
    if (runtime.current?.finish()) setConfirmFinish(false);
  }
  function toggleEffects(next: boolean) {
    effectsRef.current = next;
    runtime.current?.setEffectsEnabled(next);
    setEffects(runtime.current?.effectsEnabled() ?? next);
  }
  function toggleSound(next: boolean) {
    soundRef.current = next;
    runtime.current?.setSoundEnabled(next);
    setSound(next);
  }
  function openTool() { runtime.current?.toggleBomb(); }
  useEffect(() => {
    if (introOpen || !autoplay.current || !runtime.current) return;
    autoplay.current = false;
    runtime.current.play();
  }, [introOpen]);
  const overlay = error || !hud || hud.status !== "running";
  const ended = hud?.status === "ended";
  const paused = hud?.status === "paused";
  return <div className={styles.page}>
    <div className={styles.shell}>
      <aside className={styles.leftColumn}><section ref={(element) => { panelRefs.current.ranking = element; }} className={`${styles.sidePanel} ${styles.rankingPanel}`} data-open={panel === "ranking"} role={narrow && panel === "ranking" ? "dialog" : "region"} aria-modal={narrow && panel === "ranking" ? true : undefined} aria-label="排行榜" aria-hidden={narrow && panel !== "ranking"} inert={narrow && panel !== "ranking"}>
<header className={styles.panelHeader}><span><Trophy size={19} />排行榜</span><button type="button" className={styles.panelClose} aria-label="关闭排行榜" onClick={() => setPanel(null)}><X size={18} /></button></header><Leaderboard score={hud?.score ?? 0} board={board} loading={boardLoading} error={boardError} submit={submit}
              onRetry={retryBoard}
              onResubmit={retryScores} onLogin={loginForScores} pending={pending} storageWarning={storageWarning}
              records={records} recordError={recordError} onRemoveRecord={(id) => scoreSync.current?.discard(id)} /></section><section ref={(element) => { panelRefs.current.evolution = element; }} className={`${styles.sidePanel} ${styles.evolutionPanel}`} data-open={panel === "evolution"} role={narrow && panel === "evolution" ? "dialog" : "region"} aria-modal={narrow && panel === "evolution" ? true : undefined} aria-label="牛崽进化图鉴" aria-hidden={narrow && panel !== "evolution"} inert={narrow && panel !== "evolution"}>
<header className={styles.panelHeader}><span><BookOpen size={19} />图鉴</span><button type="button" className={styles.panelClose} aria-label="关闭牛崽进化图鉴" onClick={() => setPanel(null)}><X size={18} /></button></header><Evolution highest={hud?.highest ?? 1} /></section></aside>
      <div className={styles.gameColumn}>
        <header className={styles.topbar}>
          <Link href="/" className={styles.iconButton} aria-label="返回网站" title="返回网站"><ArrowLeft size={19} /></Link>
          <div className={styles.title}><h1>合成大牛崽</h1></div>
          <button className={styles.iconButton} type="button" aria-label="暂停" title="暂停" disabled={!hud || error || hud.status !== "running" || rulesOpen} onClick={() => runtime.current?.pause()}><Pause size={19} /></button>
        </header>
        <section className={styles.hud} aria-label="本局信息">
          <div className={styles.score}><span>本局得分</span><strong key={hud?.score ?? 0} className={styles.scoreValue} data-testid="calf-score">{hud?.score ?? 0}</strong>{clear && clear.purchases > 0 && <span key={clear.purchases} className={styles.deduction} aria-hidden="true">−{CLEAR_RULES.prices[clear.purchases - 1]}分</span>}</div>
          <div className={styles.preview}><span>下一只<em className={styles.previewLevel} data-testid="calf-next-level">Lv.{hud?.next ?? "·"}</em></span><b style={nextStyle} role={nextCharacter ? "img" : undefined} aria-label={nextCharacter ? `${nextCharacter.name}，${nextCharacter.level} 级` : undefined}>{nextCharacter ? null : hud?.next ?? "·"}</b></div>
        </section>
        <section className={styles.board} aria-label="合成大牛崽游戏"><div className={styles.playArea}>
          <canvas data-testid="calf-board" data-profile={profile.id} data-rule-version={profile.version} data-seed={seed} data-current={hud?.current} data-next={hud?.next} data-bomb={armed ? "armed" : inFlight ? "flying" : "idle"} data-bomb-uses={clear?.uses ?? 0} ref={canvas} className={styles.canvas} width={480} height={720} tabIndex={0} aria-label="游戏棋盘：左右移动瞄准，点击或松手投放；方向键瞄准，空格投放，P暂停">需要支持 Canvas 的浏览器才能游玩。</canvas>
          {overlay && <div className={`${styles.overlay}${paused ? ` ${styles.paused}` : ""}`}>
            <div className={styles.stateCard} role="region" aria-label={ended ? "本局结束" : paused ? "游戏已暂停" : "游戏开始"}>
              {ended ? null : <div className={styles.toyMark} aria-hidden="true"><i>1</i><i>1</i><i>2</i></div>}
              <h2>{error ? "稍等，游戏开小差了" : !hud ? "正在打开…" : ended ? "牛棚装满啦" : paused ? "歇一会儿" : "准备开始"}</h2>
              {ended ? <><strong className={styles.finalScore}>{hud.score}<small>分</small></strong><p className={styles.highest}>本局最高 <b>{hud.highest}</b> 级</p>
                <ScoreNotice submit={submit} signedIn={board?.signedIn ?? false} onRetry={retryScores} onLogin={loginForScores} />
                {storageWarning && <span className={styles.scoreNotice} role="alert">{storageWarning}</span>}</>
                : error ? <p>重新打开，再试一次吧。</p> : null}
              {error || ended ? <button className={styles.primaryButton} onClick={restart}><RotateCcw size={17} />{error ? "重新加载" : "再来一局"}</button>
                : hud && !confirmFinish && <div className={styles.pauseActions}>
                  <button className={styles.primaryButton} onClick={play}><Play size={17} fill="currentColor" />{paused ? "继续游戏" : "开始游戏"}</button>
                  {paused && <>
                    <button className={styles.quietButton} onClick={() => setConfirmFinish(true)}><Flag size={14} />{hud.score > 0 ? "结束本局并结算" : "退出本局"}</button>
                    <button className={styles.quietButton} onClick={restart}><RotateCcw size={14} />重新开始</button>
                  </>}
                </div>}
              {hud && paused && confirmFinish && <div className={styles.finishConfirm} role="alertdialog" aria-labelledby="calf-finish-title" aria-describedby="calf-finish-description">
                <h3 id="calf-finish-title">{hud.score > 0 ? "现在结算吗？" : "退出这局吗？"}</h3>
                <p id="calf-finish-description">{hud.score > 0 ? `将按当前 ${hud.score} 分结算并上传，本局不能继续。` : "当前是 0 分，不会上传成绩。"}</p>
                <div className={styles.pauseActions}>
                  <button className={styles.primaryButton} onClick={finishGame}><Flag size={17} />{hud.score > 0 ? "确认结束并结算" : "确认退出"}</button>
                  <button className={styles.quietButton} autoFocus onClick={() => setConfirmFinish(false)}>取消，继续游戏</button>
                </div>
              </div>}
            </div>
          </div>}
        </div></section>
        <footer className={styles.bottomBar}>          <button type="button" className={styles.clearButton} data-testid="calf-clear-button"
            aria-pressed={armed}
            data-state={armed ? "armed" : inFlight ? "flying" : hasClear ? "ready" : maxed ? "maxed" : canBuy ? "buy" : "locked"}
            aria-label={armed ? "炸弹已就绪，再次点击切回普通牛崽" : inFlight ? "炸弹下落中，等待引爆" : !hud ? "范围清除载入中" : hasClear ? "范围清除，可用 1 次" : maxed ? "范围清除次数已用完" : `购买范围清除，${priceLabel}`}
            disabled={toolDisabled} onClick={openTool}>
            <Bomb size={15} />
            <span>{toolLabel}</span>
            {toolSub && <small>{toolSub}</small>}
          </button><button type="button" className={styles.rulesButton} onClick={openRules}><CircleHelp size={17} />规则</button></footer>
        <nav className={styles.mobileNav} aria-label="游戏面板">
          <button type="button" onClick={(event) => openPanel("ranking", event.currentTarget)}><Trophy size={16} />排行</button>
          <button type="button" onClick={(event) => openPanel("evolution", event.currentTarget)}><BookOpen size={16} />图鉴</button>
          <button type="button" onClick={(event) => openPanel("music", event.currentTarget)}><Music2 size={16} />音乐</button>
        </nav>
      {experiments && <details className={styles.experimentPanel} data-testid="calf-experiments">
        <summary>实验 {profile.id} · <span>{seed || "准备中"}</span></summary>
        <label>参数组<select aria-label="实验参数组" value={profile.id} disabled={!hud} onChange={(event) => startExperiment(event.target.value as ProfileId, seed)}>
          {Object.values(PROFILES).map((item) => <option key={item.id} value={item.id}>{item.id} · {item.label}</option>)}
        </select></label>
        <label>Seed<input aria-label="实验种子" maxLength={128} value={seedDraft} onChange={(event) => setSeedDraft(event.target.value)} /></label>
        <button type="button" disabled={!hud} onClick={() => startExperiment(profile.id, seedDraft)}>按此 seed 重开</button>
        <small>{profile.version}<br />半径 {profile.radii.join(" / ")}<br />权重 {profile.spawnWeights.join(" / ")}；切换会重开本局</small>
      </details>}
      </div>
      <aside className={styles.rightColumn}><section ref={(element) => { panelRefs.current.music = element; }} className={`${styles.sidePanel} ${styles.musicPanel}`} data-open={panel === "music"} role={narrow && panel === "music" ? "dialog" : "region"} aria-modal={narrow && panel === "music" ? true : undefined} aria-label="音乐播放器" aria-hidden={narrow && panel !== "music"} inert={narrow && panel !== "music"}>
<header className={styles.panelHeader}><span><Music2 size={19} />音乐</span><button type="button" className={styles.panelClose} aria-label="关闭音乐播放器" onClick={() => setPanel(null)}><X size={18} /></button></header><GameMusic ref={music} visible={!narrow || panel === "music"} /></section></aside>
    </div>
    {narrow && panel && <div className={styles.drawerBackdrop} aria-hidden="true" onClick={() => setPanel(null)} />}
    <canvas ref={comboCanvas} className={styles.comboCanvas} data-testid="calf-combo-overlay" aria-hidden="true" />
    {loginOpen && <AccountLoginDialog returnTo={typeof window !== "undefined" ? window.location.pathname + window.location.search : "/games/merge-calf"} onClose={() => setLoginOpen(false)} onSignedIn={() => { setLoginOpen(false); void scoreSync.current?.sync(true); }} />}
    {introOpen && <IntroDialog onStart={startFromIntro} onClose={() => setIntroOpen(false)} />}
    {rulesOpen && <RulesDialog debug={experiments} version={profile.version} seed={seed} effects={effects} sound={sound} onToggleSound={toggleSound} reducedMotion={reducedMotion} onToggleEffects={toggleEffects} onClose={() => setRulesOpen(false)} />}
  </div>;
}

function LevelStrip() {
  return <ol className={styles.levels} aria-label="11级合成顺序">{LEVEL_COLORS.map((color, i) => <li key={color} style={{ "--level-color": color } as CSSProperties}>{i + 1}</li>)}</ol>;
}

function IntroDialog({ onStart, onClose }: { onStart: () => void; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    const overflow = document.body.style.overflow;
    element?.showModal();
    document.body.style.overflow = "hidden";
    return () => { element?.close(); document.body.style.overflow = overflow; };
  }, []);
  return <dialog ref={dialog} className={`${styles.rulesDialog} ${styles.introDialog}`} aria-labelledby="calf-intro-title" onCancel={(event) => { event.preventDefault(); onClose(); }}>
    <header><div><span className={styles.kicker}>QUICK START</span><h2 id="calf-intro-title">先玩个明白</h2></div><button className={styles.iconButton} aria-label="关闭游戏说明" onClick={onClose}><X size={19} /></button></header>
    <p className={styles.introLead}>投下牛崽，让相同等级相遇，尽量叠得更高。</p>
    <ol className={styles.introSteps}>
      <li><b>1</b><span><strong>瞄准，再投放</strong><small>鼠标跟随，点击或触屏松手；空格 / Enter 也能投放。</small></span></li>
      <li><b>2</b><span><strong>相同等级会合成</strong><small>两只同等级牛崽碰撞后，合成更高一级并加分。</small></span></li>
      <li><b>3</b><span><strong>别越过警戒线</strong><small>新牛崽有 1 秒保护；越线持续 2 秒，本局结束。</small></span></li>
      <li><b>4</b><span><strong>暂停也能结算</strong><small>合成与炸弹清除会得分；暂停后可结束本局并上传当前成绩。</small></span></li>
    </ol>
    <div className={styles.introActions}>
      <button className={styles.primaryButton} autoFocus onClick={onStart}><Play size={17} fill="currentColor" />开始游戏</button>
      <button className={styles.quietButton} onClick={onClose}>先看看</button>
    </div>
  </dialog>;
}

function RulesDialog({ debug, version, seed, effects, sound, onToggleSound, reducedMotion, onToggleEffects, onClose }: { debug: boolean; version: string; seed: string; effects: boolean; sound: boolean; onToggleSound: (next: boolean) => void; reducedMotion: boolean; onToggleEffects: (next: boolean) => void; onClose: () => void }) {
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
      <li><strong>范围清除</strong><p>每局免费1次，之后用本局得分按50/100/150分购买。点击道具将下次投放换成炸弹，再点可切回；松手投出才消耗机会。落地或碰到牛崽后爆炸，半径为棋盘内部宽度的18%，每只按等级回收1–11分。</p></li>
      <li><strong>别让牛棚太拥挤</strong><p>新圆球有1秒出生豁免；之后任一圆球持续越过警戒线2秒，本局结束。</p></li>
    </ol>
    <p className={styles.ruleNote}>打开规则或离开窗口会暂停。关闭规则后，请点击「继续游戏」。</p>
    <details className={styles.details}><summary>计分说明</summary><p>合成至k级加 k×(k−1)÷2 分。炸弹按清除等级回收分数，购买道具扣除本局得分。登录后，本局成绩会在结束时自动提交，排行榜只保留个人最佳。</p><p>键盘：← → 瞄准，空格 / Enter 投放，P 暂停。</p>{debug && <p>规则 {version}<br />种子 {seed || "准备中"}</p>}</details>
    <div className={styles.fxRow}><span>动态特效<small>粒子、挤压与连击提示</small></span><button type="button" role="switch" aria-checked={effects} aria-label="动态特效" disabled={reducedMotion} className={styles.fxSwitch} onClick={() => onToggleEffects(!effects)}><i aria-hidden="true" /></button></div>
    <div className={styles.fxRow}><span>游戏音效<small>碰撞、合成、炸弹与连击播报</small></span><button type="button" role="switch" aria-checked={sound} aria-label="游戏音效" className={styles.fxSwitch} onClick={() => onToggleSound(!sound)}><i aria-hidden="true" /></button></div>
    {reducedMotion && <p className={styles.fxNote}>系统已开启“减少动态效果”，特效保持关闭。</p>}
    <button className={styles.primaryButton} onClick={onClose}>知道了</button>
  </dialog>;
}
