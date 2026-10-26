import type { ImpactEvent, MergeEvent } from "../physics/matter-adapter";
import type { ComboState } from "../core/combo";

export const SOUND_ASSETS = {
  knock: "/games/merge-calf/audio/watermelon-842a85f/knock.mp3",
  boom: "/games/merge-calf/audio/watermelon-842a85f/boom.mp3",
  water: "/games/merge-calf/audio/watermelon-842a85f/water.mp3",
} as const;
export const COMBO_VOICE_ASSETS = {
  good: "/games/merge-calf/audio/combo-v1/good.mp3",
  amazing: "/games/merge-calf/audio/combo-v1/amazing.mp3",
  excellent: "/games/merge-calf/audio/combo-v1/excellent.mp3",
  unbelievable: "/games/merge-calf/audio/combo-v1/unbelievable.mp3",
} as const;
export const COMBO_VOICE_RULES = { thresholds: [2, 4, 6, 8], delayMs: 150, fadeSeconds: 0.04, effectDuck: 0.45, volume: 1.6 } as const;
type CalloutClip = keyof typeof COMBO_VOICE_ASSETS;
type Clip = keyof typeof SOUND_ASSETS | CalloutClip;
type Voice = { source: AudioBufferSourceNode; gain: GainNode; callout: boolean; stopping: boolean };
type Callout = { clip: CalloutClip; tier: number };

/** Event feedback only: never consumes gameplay RNG or changes physics/score. */
export class GameSound {
  private context: AudioContext | null = null;
  private master: GainNode | null = null;
  private effectBus: GainNode | null = null;
  private readonly buffers = new Map<Clip, AudioBuffer>();
  private readonly voices = new Set<Voice>();
  private readonly lastFrame = new Map<string, number>();
  private active = false;
  private disposed = false;
  private enabled: boolean;
  private comboChain: number | null = null;
  private highestTier = 0;
  private pendingCallout: Callout | null = null;
  private calloutTimer: ReturnType<typeof setTimeout> | null = null;
  private currentCallout: { voice: Voice; tier: number } | null = null;

  constructor(enabled = true) { this.enabled = enabled; }

  /** Called synchronously inside the user's Start/Continue/keyboard gesture. */
  start() {
    if (this.disposed) return;
    this.active = true;
    if (!this.enabled || typeof window === "undefined") return;
    try {
      const Context = window.AudioContext
        ?? (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Context) return;
      if (!this.context) {
        const context = new Context();
        this.context = context;
        this.master = context.createGain();
        this.master.gain.value = 0.35;
        this.master.connect(context.destination);
        this.effectBus = context.createGain();
        this.effectBus.gain.value = 1;
        this.effectBus.connect(this.master);
        for (const [clip, url] of Object.entries({ ...SOUND_ASSETS, ...COMBO_VOICE_ASSETS })) {
          void this.load(context, clip as Clip, url);
        }
      }
      void this.context.resume().catch(() => {});
    } catch { /* Audio support or browser policy must never block gameplay. */ }
  }

  private async load(context: AudioContext, clip: Clip, url: string) {
    try {
      const response = await fetch(url);
      if (!response.ok || this.disposed) return;
      const bytes = await response.arrayBuffer();
      if (this.disposed) return;
      const buffer = await context.decodeAudioData(bytes);
      if (!this.disposed) this.buffers.set(clip, buffer);
    } catch { /* Missing/unsupported audio stays silent; no delayed playback. */ }
  }

  private ready() {
    return !this.disposed && this.active && this.enabled && this.context?.state === "running";
  }

  private throttle(kind: string, frame: number, gap: number) {
    if (!this.ready() || frame - (this.lastFrame.get(kind) ?? -Infinity) < gap) return false;
    this.lastFrame.set(kind, frame);
    return true;
  }

  impact(event: Pick<ImpactEvent, "speed" | "frame">) {
    if (!Number.isFinite(event.speed) || event.speed < 2.2 || !this.buffers.has("knock")) return;
    if (this.throttle("impact", event.frame, 8)) this.play("knock", Math.min(0.45, 0.12 + event.speed * 0.018));
  }

  merged(event: Pick<MergeEvent, "frame">) {
    if (!this.throttle("merge", event.frame, 3)) return;
    // The upstream game layers these same two clips on each merge.
    this.play("boom", 0.55);
    this.play("water", 0.42);
  }

  exploded(event: { frame: number }) {
    if (this.throttle("bomb", event.frame, 3)) this.play("boom", 0.9);
  }

  /** The badge supplies the same logical chain even when visual effects are off. */
  combo(combo: ComboState) {
    if (combo.chainId !== this.comboChain) {
      this.cancelPending(); this.comboChain = combo.chainId; this.highestTier = 0;
    }
    const tier = COMBO_VOICE_RULES.thresholds.filter((threshold) => combo.count >= threshold).length;
    if (tier <= this.highestTier) return;
    this.highestTier = tier;
    const clip = (Object.keys(COMBO_VOICE_ASSETS) as CalloutClip[])[tier - 1];
    // Loading/unmuting never replays an old milestone.
    if (!clip || !this.ready() || !this.buffers.has(clip)) return;
    this.pendingCallout = { clip, tier };
    if (this.calloutTimer !== null) return;
    this.calloutTimer = setTimeout(() => {
      const pending = this.pendingCallout;
      this.calloutTimer = null; this.pendingCallout = null;
      if (pending && this.ready()) this.announce(pending);
    }, COMBO_VOICE_RULES.delayMs);
  }

  private ramp(parameter: AudioParam, value: number, seconds: number) {
    const now = this.context?.currentTime ?? 0;
    parameter.cancelScheduledValues(now);
    parameter.setValueAtTime(parameter.value, now);
    parameter.linearRampToValueAtTime(value, now + seconds);
  }

  private announce(callout: Callout) {
    if (!this.context) return;
    const previous = this.currentCallout;
    // Lower/equal calls from another chain never interrupt a higher voice.
    if (previous && previous.tier >= callout.tier) return;
    let when = this.context.currentTime;
    if (previous) {
      when += COMBO_VOICE_RULES.fadeSeconds;
      this.ramp(previous.voice.gain.gain, 0, COMBO_VOICE_RULES.fadeSeconds);
      try { previous.voice.source.stop(when); previous.voice.stopping = true; } catch { /* Already ended. */ }
    }
    const voice = this.play(callout.clip, COMBO_VOICE_RULES.volume, true, when);
    if (voice) {
      this.currentCallout = { voice, tier: callout.tier };
      if (this.effectBus) this.ramp(this.effectBus.gain, COMBO_VOICE_RULES.effectDuck, 0.025);
    }
  }

  private play(clip: Clip, volume: number, callout = false, when = this.context?.currentTime ?? 0): Voice | undefined {
    const context = this.context;
    const buffer = this.buffers.get(clip);
    if (!this.ready() || !context || !this.master || !this.effectBus || !buffer) return;
    // Bound polyphony even during chain merges; reclaim the oldest voice.
    const effects = [...this.voices].filter((voice) => !voice.callout);
    if (!callout && effects.length >= 8) this.release(effects[0]);
    let voice: Voice | undefined;
    try {
      const source = context.createBufferSource();
      const gain = context.createGain();
      voice = { source, gain, callout, stopping: false };
      source.buffer = buffer;
      gain.gain.value = volume;
      source.connect(gain).connect(callout ? this.master : this.effectBus);
      this.voices.add(voice);
      const current = voice;
      source.onended = () => this.release(current);
      source.start(when);
      return voice;
    } catch { if (voice) this.release(voice); }
  }

  private release(voice: Voice) {
    voice.source.onended = null;
    if (!voice.stopping) { try { voice.source.stop(); voice.stopping = true; } catch { /* Already finished. */ } }
    voice.source.disconnect(); voice.gain.disconnect();
    this.voices.delete(voice);
    if (this.currentCallout?.voice === voice) {
      this.currentCallout = null;
      if (this.effectBus) this.ramp(this.effectBus.gain, 1, 0.08);
    }
  }

  setEnabled(enabled: boolean) {
    this.enabled = enabled;
    if (!enabled) this.stopVoices();
    else if (this.active) this.start();
  }

  private cancelPending() {
    if (this.calloutTimer !== null) clearTimeout(this.calloutTimer);
    this.calloutTimer = null; this.pendingCallout = null;
  }

  private stopVoices() { this.cancelPending(); for (const voice of this.voices) this.release(voice); }

  pause() { this.active = false; this.stopVoices(); }

  dispose() {
    if (this.disposed) return;
    this.disposed = true; this.pause();
    this.buffers.clear(); this.lastFrame.clear();
    const context = this.context;
    this.context = null; this.master?.disconnect(); this.master = null;
    this.effectBus?.disconnect(); this.effectBus = null;
    if (context) void context.close().catch(() => {});
  }
}
