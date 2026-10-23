import { GameSession, type Hud } from "../core/session";
import { quantizeX, RULES } from "../core/rules";
import { CalfPhysics } from "../physics/matter-adapter";
import { attachInput } from "./input";
import { FixedLoop } from "./loop";
import { createRenderer } from "./renderer";

export function createRuntime(canvas: HTMLCanvasElement, seed: string, notify: (hud: Hud) => void, onError: () => void) {
  const session = new GameSession(seed, (hud) => {
    notify(hud);
    if (hud.status === "ended") loop.stop();
  });
  const physics = new CalfPhysics(session);
  let disposed = false;
  let aim = RULES.width / 2;
  let input: ReturnType<typeof attachInput> | undefined;
  let observer: ResizeObserver | undefined;
  const loop = new FixedLoop({ request: (fn) => requestAnimationFrame(fn), cancel: (id) => cancelAnimationFrame(id) }, () => physics.step(), () => draw(), () => { dispose(); onError(); });
  let renderer: ReturnType<typeof createRenderer>;
  function draw() {
    if (disposed) return;
    aim = quantizeX(aim, session.snapshot().current) / RULES.positionScale;
    renderer.draw(aim);
  }
  function pause() { if (disposed) return; input?.reset(); loop.stop(); session.pause(); draw(); }
  function play() {
    if (disposed || document.hidden || document.querySelector("dialog[open]")) return;
    session.play();
    if (session.snapshot().status === "running") loop.start();
  }
  function aimAt(x: number) { aim = x; draw(); }
  function visibility() { if (document.hidden) pause(); }
  function modal() { if (document.querySelector("dialog[open]")) pause(); }
  const modalObserver = new MutationObserver(modal);
  function dispose() {
    if (disposed) return;
    disposed = true; loop.stop(); input?.dispose(); observer?.disconnect(); modalObserver.disconnect();
    window.removeEventListener("blur", pause); window.removeEventListener("pagehide", pause);
    document.removeEventListener("visibilitychange", visibility);
    physics.dispose();
  }
  try {
    renderer = createRenderer(canvas, physics);
    renderer.resize();
    input = attachInput(canvas, { aim: aimAt, drop: () => { session.queueDrop(aim); }, move: (delta) => aimAt(aim + delta), toggle: () => session.snapshot().status === "running" ? pause() : play() });
    observer = new ResizeObserver(() => { try { renderer.resize(); draw(); } catch { dispose(); onError(); } });
    observer.observe(canvas);
    modalObserver.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["open"] });
    window.addEventListener("blur", pause); window.addEventListener("pagehide", pause);
    document.addEventListener("visibilitychange", visibility);
    notify(session.snapshot()); draw();
    return { play, pause, dispose };
  } catch (error) { dispose(); throw error; }
}

export type GameRuntime = ReturnType<typeof createRuntime>;
