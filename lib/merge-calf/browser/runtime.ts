import { DEFAULT_PROFILE, type GameProfile } from "../core/profiles";
import { GameSession, type Hud } from "../core/session";
import { quantizeBombX, quantizeX, RULES } from "../core/rules";
import { CalfPhysics } from "../physics/matter-adapter";
import { createRenderer } from "./renderer";
import { Effects } from "./effects";
import { getSpriteBank } from "./sprites";
import { attachInput } from "./input";
import { FixedLoop } from "./loop";
import { GameSound } from "./sound";

export type RuntimeOptions = { effects?: boolean; sound?: boolean; profile?: GameProfile; comboCanvas?: HTMLCanvasElement; now?: () => number };

function prefersReducedMotion() {
  return typeof window !== "undefined"
    && typeof window.matchMedia === "function"
    && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** `?fx=0|1` wins over the server-rendered default; both are only visual. */
function initialEffects(explicit: boolean | undefined) {
  if (typeof window !== "undefined" && window.location) {
    const param = new URLSearchParams(window.location.search).get("fx");
    if (param === "0") return false;
    if (param === "1") return true;
  }
  return explicit !== false;
}

export function createRuntime(canvas: HTMLCanvasElement, seed: string, notify: (hud: Hud) => void, onError: () => void, options: RuntimeOptions = {}) {
  const sound = new GameSound(options.sound !== false);
  const effects = new Effects({
    seed,
    enabled: initialEffects(options.effects),
    reduced: prefersReducedMotion(),
    sprites: getSpriteBank(),
  });
  const session = new GameSession(seed, (hud) => {
    notify(hud);
    if (hud.status === "ended") {
      sound.pause();
      loop.stop();
    }
  }, options.profile ?? DEFAULT_PROFILE, options.now);
  const physics = new CalfPhysics(session, {
    impact: (event) => { effects.impact(event); sound.impact(event); },
    merged: (event) => { const combo = effects.merged(event); sound.merged(event); sound.combo(combo); },
    exploded: (event) => {
      sound.exploded(event);
      effects.update(event.frame);
      effects.forget(event.ids);
      effects.clearBurst({ ...event, count: event.ids.length });
    },
  });
  let disposed = false;
  let aim = RULES.width / 2;
  let aiming = false;
  let input: ReturnType<typeof attachInput> | undefined;
  let observer: ResizeObserver | undefined;
  const loop = new FixedLoop({ request: (fn) => requestAnimationFrame(fn), cancel: (id) => cancelAnimationFrame(id) }, () => physics.step(), () => draw(), () => { dispose(); onError(); });
  let renderer: ReturnType<typeof createRenderer>;

  function draw() {
    if (disposed) return;
    effects.update(session.frame);
    const hud = session.snapshot();
    aim = (hud.clear.armed ? quantizeBombX(aim) : quantizeX(aim, hud.current, session.profile)) / RULES.positionScale;
    renderer.draw(aim, aiming);
  }
  function toggleBomb() {
    if (disposed || session.snapshot().status !== "running") return false;
    if (!session.hasClear() && !session.buyClear()) return false;
    input?.reset();
    const changed = session.toggleBomb();
    draw();
    return changed;
  }
  function pause() {
    if (disposed) return;
    aiming = false; input?.reset(); loop.stop(); sound.pause(); session.pause(); draw();
  }
  function finish() {
    if (disposed || !session.finish()) return false;
    aiming = false;
    input?.reset();
    draw();
    return true;
  }
  function play() {
    if (disposed || document.hidden || document.querySelector("dialog[open]")) return;
    session.play();
    if (session.snapshot().status === "running") { sound.start(); loop.start(); }
  }
  function aimAt(x: number) { aim = x; aiming = true; draw(); }
  function drop() {
    // Also unlock from a fresh pointer/keyboard gesture after an async restart.
    if (session.snapshot().status === "running") sound.start();
    session.queueDrop(aim); aiming = false; draw();
  }
  function visibility() { if (document.hidden) pause(); }
  function modal() { if (document.querySelector("dialog[open]")) pause(); }
  const modalObserver = new MutationObserver(modal);
  function setEffectsEnabled(enabled: boolean) { effects.setEnabled(enabled); draw(); }
  function dispose() {
    if (disposed) return;
    disposed = true; loop.stop(); input?.dispose(); observer?.disconnect(); modalObserver.disconnect();
    window.removeEventListener("blur", pause); window.removeEventListener("pagehide", pause);
    document.removeEventListener("visibilitychange", visibility);
    physics.dispose();
    sound.dispose();
    effects.clear();
  }
  try {
    renderer = createRenderer(canvas, physics, effects, options.comboCanvas);
    renderer.resize();
    input = attachInput(canvas, {
      aim: (x) => { aimAt(x); },
      drop: () => { drop(); },
      move: (delta) => { aimAt(aim + delta); },
      toggle: () => {
        if (session.snapshot().status === "running") pause();
        else play();
      },
      aiming: (on) => { aiming = on; draw(); },
    });
    observer = new ResizeObserver(() => { try { renderer.resize(); draw(); } catch { dispose(); onError(); } });
    observer.observe(canvas);
    if (options.comboCanvas) observer.observe(options.comboCanvas);
    modalObserver.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["open"] });
    window.addEventListener("blur", pause); window.addEventListener("pagehide", pause);
    document.addEventListener("visibilitychange", visibility);
    notify(session.snapshot()); draw();
    return {
      play, pause, finish, dispose, setEffectsEnabled,
      setSoundEnabled: (enabled: boolean) => { if (!disposed) sound.setEnabled(enabled); },
      effectsEnabled: () => effects.enabled,
      reducedMotion: () => effects.reducedMotion,
      summary: () => session.summary(),
      toggleBomb,
    };
  } catch (error) { dispose(); throw error; }
}

export type GameRuntime = ReturnType<typeof createRuntime>;
