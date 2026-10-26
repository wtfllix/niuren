/**
 * Tiny procedural ambience for the game. No external asset or autoplay:
 * the AudioContext is created/resumed only from the user's toggle click.
 */
export class AmbientSound {
  private context: AudioContext | null = null;
  private master: GainNode | null = null;
  private playing = false;
  private suspendTimer: number | null = null;

  async start() {
    if (this.playing) return;
    const Context = window.AudioContext
      ?? (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Context) throw new Error("AudioContext unavailable");
    if (!this.context) {
      const context = new Context();
      this.context = context;
      const master = context.createGain();
      master.gain.value = 0;
      master.connect(context.destination);
      this.master = master;

      const pad = context.createBiquadFilter();
      pad.type = "lowpass";
      pad.frequency.value = 420;
      pad.Q.value = 0.7;
      const padGain = context.createGain();
      padGain.gain.value = 0.16;
      pad.connect(padGain).connect(master);

      for (const [frequency, type, detune] of [[110, "sine", 0], [164.81, "sine", 4], [220, "triangle", -3]] as const) {
        const oscillator = context.createOscillator();
        oscillator.type = type;
        oscillator.frequency.value = frequency;
        oscillator.detune.value = detune;
        oscillator.connect(pad);
        oscillator.start();
      }

      const lfo = context.createOscillator();
      lfo.frequency.value = 0.045;
      const lfoDepth = context.createGain();
      lfoDepth.gain.value = 90;
      lfo.connect(lfoDepth).connect(pad.frequency);
      lfo.start();

      const noise = context.createBuffer(1, context.sampleRate * 2, context.sampleRate);
      const channel = noise.getChannelData(0);
      let last = 0;
      for (let i = 0; i < channel.length; i++) {
        last = last * 0.96 + (Math.random() * 2 - 1) * 0.04;
        channel[i] = last * 4;
      }
      const source = context.createBufferSource();
      source.buffer = noise;
      source.loop = true;
      const breeze = context.createBiquadFilter();
      breeze.type = "bandpass";
      breeze.frequency.value = 760;
      breeze.Q.value = 0.6;
      const breezeGain = context.createGain();
      breezeGain.gain.value = 0.018;
      source.connect(breeze).connect(breezeGain).connect(master);
      source.start();
    }
    if (this.suspendTimer !== null) {
      window.clearTimeout(this.suspendTimer);
      this.suspendTimer = null;
    }
    await this.context.resume();
    this.master?.gain.cancelScheduledValues(this.context.currentTime);
    this.master?.gain.setTargetAtTime(0.035, this.context.currentTime, 0.8);
    this.playing = true;
  }

  stop() {
    if (!this.playing || !this.context || !this.master) return;
    this.playing = false;
    this.master.gain.cancelScheduledValues(this.context.currentTime);
    this.master.gain.setTargetAtTime(0, this.context.currentTime, 0.25);
    this.suspendTimer = window.setTimeout(() => {
      this.suspendTimer = null;
      if (!this.playing && this.context?.state === "running") void this.context.suspend();
    }, 900);
  }

  suspend() {
    if (this.playing && this.context?.state === "running") void this.context.suspend();
  }

  resume() {
    if (this.playing && this.context?.state === "suspended") void this.context.resume();
  }

  dispose() {
    this.playing = false;
    if (this.suspendTimer !== null) window.clearTimeout(this.suspendTimer);
    this.suspendTimer = null;
    if (this.context) void this.context.close();
    this.context = null;
    this.master = null;
  }
}
