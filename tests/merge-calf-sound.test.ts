import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { ComboCounter } from "@/lib/merge-calf/core/combo";
import { Effects } from "@/lib/merge-calf/browser/effects";
import { GameSound, SOUND_ASSETS, COMBO_VOICE_ASSETS, COMBO_VOICE_RULES } from "@/lib/merge-calf/browser/sound";

class FakeGain {
  gain = { value: 0, cancelScheduledValues: vi.fn(), setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn() };
  connect = vi.fn(() => this);
  disconnect = vi.fn();
}
class FakeSource {
  buffer: unknown;
  onended: (() => void) | null = null;
  start = vi.fn();
  stop = vi.fn();
  connect = vi.fn((gain: FakeGain) => gain);
  disconnect = vi.fn();
}
class FakeContext {
  static instances: FakeContext[] = [];
  state = "suspended";
  destination = {};
  currentTime = 0;
  gains: FakeGain[] = [];
  sources: FakeSource[] = [];
  constructor() { FakeContext.instances.push(this); }
  createGain() { const gain = new FakeGain(); this.gains.push(gain); return gain; }
  createBufferSource() { const source = new FakeSource(); this.sources.push(source); return source; }
  resume = vi.fn(async () => { this.state = "running"; });
  close = vi.fn(async () => { this.state = "closed"; });
  decodeAudioData = vi.fn(async (bytes: ArrayBuffer) => ({ duration: .5, clip: new TextDecoder().decode(bytes) }));
}
function environment() {
  FakeContext.instances = [];
  vi.stubGlobal("window", { AudioContext: FakeContext });
  const fetch = vi.fn(async (url: string) => ({ ok: true, arrayBuffer: async () => new TextEncoder().encode(url).buffer }));
  vi.stubGlobal("fetch", fetch);
  return fetch;
}
async function loaded() { await vi.waitFor(() => expect(FakeContext.instances[0].decodeAudioData).toHaveBeenCalledTimes(7)); await Promise.resolve(); }
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe("merge calf sound", () => {
  it("waits for user activation and throttles collisions, keeping the upstream two-clip merge", async () => {
    const fetch = environment(); const sound = new GameSound();
    sound.impact({ frame: 0, speed: 10 });
    expect(FakeContext.instances).toHaveLength(0); expect(fetch).not.toHaveBeenCalled();
    sound.start(); await loaded();
    expect(fetch.mock.calls.map(([url]) => url)).toEqual(Object.values({ ...SOUND_ASSETS, ...COMBO_VOICE_ASSETS }));
    const ctx = FakeContext.instances[0];
    sound.impact({ frame: 1, speed: 1 }); expect(ctx.sources).toHaveLength(0);
    sound.impact({ frame: 1, speed: 4 }); sound.impact({ frame: 2, speed: 4 });
    expect(ctx.sources).toHaveLength(1);
    sound.impact({ frame: 9, speed: 5 }); expect(ctx.sources).toHaveLength(2);
    sound.merged({ frame: 9 }); expect(ctx.sources).toHaveLength(4);
    sound.merged({ frame: 9 }); expect(ctx.sources).toHaveLength(4);
    sound.exploded({ frame: 9 }); expect(ctx.sources).toHaveLength(5);
    sound.dispose();
  });

  it("stops all voices on mute, pause and dispose; never plays queued sounds after loading", async () => {
    environment(); const sound = new GameSound(); sound.start();
    sound.merged({ frame: 0 }); sound.pause(); await loaded();
    const ctx = FakeContext.instances[0];
    sound.merged({ frame: 20 }); expect(ctx.sources).toHaveLength(0);
    sound.start(); sound.merged({ frame: 30 }); expect(ctx.sources).toHaveLength(2);
    sound.setEnabled(false); expect(ctx.sources.every(source => source.stop.mock.calls.length === 1)).toBe(true);
    sound.exploded({ frame: 40 }); expect(ctx.sources).toHaveLength(2);
    sound.setEnabled(true); sound.exploded({ frame: 50 }); expect(ctx.sources).toHaveLength(3);
    sound.pause(); expect(ctx.sources[2].stop).toHaveBeenCalledOnce();
    sound.start(); sound.merged({ frame: 60 });
    sound.dispose(); sound.dispose(); sound.start(); sound.exploded({ frame: 70 });
    expect(ctx.close).toHaveBeenCalledOnce(); expect(ctx.sources).toHaveLength(5);
    expect(ctx.sources.every(source => source.stop.mock.calls.length === 1)).toBe(true);
  });

  it("caps overlapping voices and releases naturally ended nodes", async () => {
    environment(); const sound = new GameSound(); sound.start(); await loaded();
    const ctx = FakeContext.instances[0];
    for (let frame = 0; frame < 30; frame += 3) sound.merged({ frame });
    expect(ctx.sources).toHaveLength(20);
    expect(ctx.sources.filter(source => !source.stop.mock.calls.length)).toHaveLength(8);
    ctx.sources[19].onended?.(); expect(ctx.sources[19].disconnect).toHaveBeenCalledOnce();
    sound.dispose(); expect(ctx.sources.every(source => source.stop.mock.calls.length === 1)).toBe(true);
  });

  it("fails silently when audio is missing or unsupported and stays silent while disabled", async () => {
    const fetch = environment(); const muted = new GameSound(false); muted.start();
    expect(fetch).not.toHaveBeenCalled(); muted.dispose();
    vi.stubGlobal("window", {}); expect(() => new GameSound().start()).not.toThrow();
    vi.stubGlobal("window", { AudioContext: FakeContext });
    fetch.mockRejectedValue(new Error("missing")); const sound = new GameSound(); sound.start();
    await Promise.resolve(); sound.merged({ frame: 20 }); sound.dispose();
    expect(FakeContext.instances[0].sources).toHaveLength(0);
  });
});


function spoken(ctx: FakeContext) { return ctx.sources.filter((source) => (source.buffer as { clip: string }).clip.includes("/combo-v1/")); }
function words(ctx: FakeContext) { return spoken(ctx).map((source) => (source.buffer as { clip: string }).clip.split("/").at(-1)); }

describe("combo voice callouts", () => {
  it("keeps the requested 2/4/6/8 voice milestones", () => {
    expect([...COMBO_VOICE_RULES.thresholds]).toEqual([2, 4, 6, 8]);
  });
  it("ships all four versioned clips with matching source manifest hashes", () => {
    const manifest = JSON.parse(readFileSync("public/games/merge-calf/audio/combo-v1/sources.json", "utf8"));
    for (const [name, url] of Object.entries(COMBO_VOICE_ASSETS)) {
      const bytes = readFileSync("public" + url);
      expect(bytes.length).toBe(manifest.clips[name].bytes);
      expect(createHash("sha256").update(bytes).digest("hex")).toBe(manifest.clips[name].sha256);
    }
  });

  it("announces each 2/4/6/8 milestone once and rearms only on a new chain", async () => {
    vi.useFakeTimers(); environment(); const sound = new GameSound(); sound.start(); await loaded();
    const ctx = FakeContext.instances[0], counter = new ComboCounter();
    for (let count = 1; count <= 12; count++) {
      sound.combo(counter.merge(count * 10));
      await vi.advanceTimersByTimeAsync(COMBO_VOICE_RULES.delayMs);
      spoken(ctx).at(-1)?.onended?.();
    }
    expect(words(ctx)).toEqual(["good.mp3", "amazing.mp3", "excellent.mp3", "unbelievable.mp3"]);
    sound.combo(counter.merge(2_000)); sound.combo(counter.merge(2_010));
    await vi.advanceTimersByTimeAsync(COMBO_VOICE_RULES.delayMs);
    expect(words(ctx).at(-1)).toBe("good.mp3");
    expect(words(ctx)).toHaveLength(5);
    sound.dispose();
  });

  it("coalesces a fast burst into its highest tier and never queues skipped tiers", async () => {
    vi.useFakeTimers(); environment(); const sound = new GameSound(); sound.start(); await loaded();
    const ctx = FakeContext.instances[0], counter = new ComboCounter();
    for (let count = 0; count < 8; count++) sound.combo(counter.merge(10));
    await vi.advanceTimersByTimeAsync(149); expect(words(ctx)).toEqual([]);
    await vi.advanceTimersByTimeAsync(1); expect(words(ctx)).toEqual(["unbelievable.mp3"]);
    await vi.advanceTimersByTimeAsync(3000); expect(words(ctx)).toHaveLength(1);
    sound.dispose();
  });

  it("fades a lower voice out before starting a higher one, ducks effects and restores them on end", async () => {
    vi.useFakeTimers(); environment(); const sound = new GameSound(); sound.start(); await loaded();
    const ctx = FakeContext.instances[0], counter = new ComboCounter();
    sound.combo(counter.merge(0)); sound.combo(counter.merge(10));
    await vi.advanceTimersByTimeAsync(150);
    const good = spoken(ctx)[0];
    expect(ctx.gains[1].gain.linearRampToValueAtTime).toHaveBeenLastCalledWith(COMBO_VOICE_RULES.effectDuck, .025);
    sound.combo(counter.merge(20)); sound.combo(counter.merge(30));
    ctx.currentTime = .3;
    await vi.advanceTimersByTimeAsync(150);
    const amazing = spoken(ctx)[1];
    expect(good.stop).toHaveBeenCalledWith(.3 + COMBO_VOICE_RULES.fadeSeconds);
    expect(amazing.start).toHaveBeenCalledWith(.3 + COMBO_VOICE_RULES.fadeSeconds);
    good.onended?.();
    expect(ctx.gains[1].gain.linearRampToValueAtTime).toHaveBeenLastCalledWith(COMBO_VOICE_RULES.effectDuck, .325);
    amazing.onended?.();
    expect(ctx.gains[1].gain.linearRampToValueAtTime).toHaveBeenLastCalledWith(1, .38);
    sound.dispose();
  });

  it("does not interrupt an active high-tier voice with a lower call from another chain", async () => {
    vi.useFakeTimers(); environment(); const sound = new GameSound(); sound.start(); await loaded();
    const ctx = FakeContext.instances[0], counter = new ComboCounter();
    for (let i = 0; i < 8; i++) sound.combo(counter.merge(0));
    await vi.advanceTimersByTimeAsync(150);
    sound.combo(counter.merge(2_000)); sound.combo(counter.merge(2_010));
    await vi.advanceTimersByTimeAsync(150);
    expect(words(ctx)).toEqual(["unbelievable.mp3"]);
    spoken(ctx)[0].onended?.();
    await vi.advanceTimersByTimeAsync(500); expect(words(ctx)).toHaveLength(1);
    sound.dispose();
  });

  it.each(["mute", "pause", "dispose"])("cancels pending and playing callouts on %s without stale playback", async (action) => {
    vi.useFakeTimers(); environment(); const sound = new GameSound(); sound.start(); await loaded();
    const ctx = FakeContext.instances[0], counter = new ComboCounter();
    sound.combo(counter.merge(0)); sound.combo(counter.merge(1));
    if (action === "mute") sound.setEnabled(false); else if (action === "pause") sound.pause(); else sound.dispose();
    await vi.advanceTimersByTimeAsync(200); expect(words(ctx)).toEqual([]);
    if (action === "dispose") return;
    sound.setEnabled(true); sound.start(); sound.combo(counter.merge(2));
    await vi.advanceTimersByTimeAsync(200); expect(words(ctx)).toEqual([]);
    sound.combo(counter.merge(3)); await vi.advanceTimersByTimeAsync(150);
    expect(words(ctx)).toEqual(["amazing.mp3"]);
    if (action === "mute") sound.setEnabled(false); else sound.pause();
    expect(spoken(ctx)[0].stop).toHaveBeenCalledOnce(); sound.dispose();
  });

  it("uses the same counter with visual effects disabled and keeps calls independent from merge throttling", async () => {
    vi.useFakeTimers(); environment(); const sound = new GameSound(); sound.start(); await loaded();
    const ctx = FakeContext.instances[0], effects = new Effects({ enabled: false }), counter = new ComboCounter();
    for (let i = 0; i < 4; i++) {
      const combo = effects.merged({
        id: i, sources: [10, 11], level: 2, x: 200, y: 300, points: 1, newHighest: false, frame: 0,
        combo: counter.merge(i * 10),
      });
      sound.merged({ frame: 0 }); sound.combo(combo);
    }
    expect(effects.combo).toBeNull();
    await vi.advanceTimersByTimeAsync(150); expect(words(ctx)).toEqual(["amazing.mp3"]);
    expect(ctx.sources.filter((source) => !spoken(ctx).includes(source))).toHaveLength(2);
    sound.dispose();
  });
});
