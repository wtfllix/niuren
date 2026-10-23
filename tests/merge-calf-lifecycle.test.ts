import { afterEach, describe, expect, it, vi } from "vitest";
import { createRuntime } from "@/lib/merge-calf/browser/runtime";
import { attachInput } from "@/lib/merge-calf/browser/input";
import type { Hud } from "@/lib/merge-calf/core/session";

class TrackedTarget extends EventTarget {
  readonly tracked = new Map<string, Set<EventListenerOrEventListenerObject>>();
  override addEventListener(type: string, listener: EventListenerOrEventListenerObject | null, options?: AddEventListenerOptions | boolean) {
    if (listener) { const set = this.tracked.get(type) ?? new Set(); set.add(listener); this.tracked.set(type, set); }
    super.addEventListener(type, listener, options);
  }
  override removeEventListener(type: string, listener: EventListenerOrEventListenerObject | null, options?: EventListenerOptions | boolean) {
    if (listener) this.tracked.get(type)?.delete(listener);
    super.removeEventListener(type, listener, options);
  }
  count() { return [...this.tracked.values()].reduce((sum, set) => sum + set.size, 0); }
}

class FakeCanvas extends TrackedTarget {
  width = 480; height = 720;
  captures = new Set<number>();
  context: object | null = new Proxy({}, { get: () => () => {} });
  getContext() { return this.context; }
  getBoundingClientRect() { return { left: 40, width: 240 }; }
  focus() {}
  setPointerCapture(id: number) { this.captures.add(id); }
  hasPointerCapture(id: number) { return this.captures.has(id); }
  releasePointerCapture(id: number) { this.captures.delete(id); }
  element() { return this as unknown as HTMLCanvasElement; }
}

function environment() {
  const win = Object.assign(new TrackedTarget(), { devicePixelRatio: 3 });
  let openModal = false;
  const doc = Object.assign(new TrackedTarget(), { hidden: false, body: {}, querySelector: () => openModal ? {} : null });
  let serial = 0, observations = 0;
  const frames = new Map<number, FrameRequestCallback>();
  let modalCallback = () => {};
  class Observer {
    active = false;
    observe() { if (!this.active) { this.active = true; observations++; } }
    disconnect() { if (this.active) { this.active = false; observations--; } }
  }
  vi.stubGlobal("window", win); vi.stubGlobal("document", doc);
  vi.stubGlobal("ResizeObserver", Observer);
  vi.stubGlobal("MutationObserver", class extends Observer { constructor(callback: () => void) { super(); modalCallback = callback; } });
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => { frames.set(++serial, callback); return serial; });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => frames.delete(id));
  return { win, doc, frames, observations: () => observations, modal: () => { openModal = true; modalCallback(); }, tick: (time: number) => {
    const [id, fn] = [...frames.entries()][0]; frames.delete(id); fn(time);
  } };
}

afterEach(() => vi.unstubAllGlobals());

describe("runtime lifecycle", () => {
  it("releases listeners, captures, observers and RAF over repeated remounts", () => {
    const env = environment(); const canvas = new FakeCanvas(); let hud: Hud | undefined;
    for (let i = 0; i < 4; i++) {
      const runtime = createRuntime(canvas.element(), "mount", (next) => { hud = next; }, () => {});
      expect(env.observations()).toBe(2);
      runtime.play(); runtime.play(); expect(env.frames.size).toBe(1);
      env.tick(0); env.tick(20);
      env.win.dispatchEvent(new Event("blur"));
      expect(hud?.status).toBe("paused"); expect(env.frames.size).toBe(0);
      runtime.play(); expect(env.frames.size).toBe(1);
      env.doc.hidden = true; env.doc.dispatchEvent(new Event("visibilitychange"));
      expect(hud?.status).toBe("paused");
      env.doc.hidden = false; env.doc.dispatchEvent(new Event("visibilitychange"));
      expect(env.frames.size).toBe(0);
      runtime.play(); runtime.dispose(); runtime.dispose(); runtime.play();
      expect(env.frames.size).toBe(0); expect(env.observations()).toBe(0);
      expect(env.win.count() + env.doc.count() + canvas.count()).toBe(0);
      expect(canvas.captures.size).toBe(0);
    }
  });
  it("pauses when a website modal opens and refuses to run behind it", () => {
    const env = environment(); let hud: Hud | undefined;
    const runtime = createRuntime(new FakeCanvas().element(), "modal", (next) => { hud = next; }, () => {});
    runtime.play(); env.modal();
    expect(hud?.status).toBe("paused"); runtime.play(); expect(env.frames.size).toBe(0);
    runtime.dispose();
  });
  it("cleans up a partially initialized runtime and a failed animation", () => {
    const env = environment(); const canvas = new FakeCanvas(); canvas.context = null;
    expect(() => createRuntime(canvas.element(), "no-canvas", () => {}, () => {})).toThrow("Canvas unavailable");
    expect(env.observations()).toBe(0); expect(env.win.count()).toBe(0);
    let failDraw = false;
    canvas.context = new Proxy({}, { get: () => () => { if (failDraw) throw new Error("draw failed"); } });
    const failure = vi.fn();
    const runtime = createRuntime(canvas.element(), "error", () => {}, failure);
    runtime.play();
    failDraw = true; env.tick(0);
    expect(failure).toHaveBeenCalledTimes(1);
    expect(env.win.count() + env.doc.count() + canvas.count()).toBe(0);
    runtime.dispose();
    expect(env.frames.size).toBe(0); expect(env.observations()).toBe(0);
  });
});

describe("pointer input", () => {
  it("cancels gestures on pointercancel, multi-touch and pause reset", () => {
    const canvas = new FakeCanvas(); const drop = vi.fn(), aim = vi.fn();
    const input = attachInput(canvas.element(), { drop, aim, move: () => {}, toggle: () => {} });
    const send = (type: string, id: number) => canvas.dispatchEvent(Object.assign(new Event(type), { pointerId: id, pointerType: "touch", clientX: 100, button: 0 }));
    send("pointerdown", 1); send("pointercancel", 1); send("pointerup", 1);
    expect(drop).not.toHaveBeenCalled();
    send("pointerdown", 1); send("pointerdown", 2); send("pointerup", 1); send("pointerup", 2);
    expect(drop).not.toHaveBeenCalled();
    send("pointerdown", 1); input.reset(); send("pointerup", 1);
    expect(drop).not.toHaveBeenCalled();
    send("pointerdown", 3); send("pointerup", 3);
    expect(drop).toHaveBeenCalledTimes(1); expect(aim).toHaveBeenLastCalledWith(120);
    input.dispose(); expect(canvas.count()).toBe(0); expect(canvas.captures.size).toBe(0);
  });
});
