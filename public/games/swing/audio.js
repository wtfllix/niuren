import { recordings } from "./recordings.js";

export class Voice {
  constructor(onError) {
    this.onError = onError;
    this.context = null;
    this.source = null;
    this.muted = false;
    this.loading = null;
    this.error = "";
    this.buffers = [];
    this.lastIndex = -1;
    this.speed = 0;
    this.enabled = false;
  }

  unlock() {
    try {
      if (!this.context || this.context.state === "closed") {
        const Audio = window.AudioContext || window.webkitAudioContext;
        if (!Audio) throw new Error("Audio unavailable");
        this.source = null;
        this.buffers = [];
        this.lastIndex = -1;
        this.context = new Audio();
        this.volume = this.context.createGain();
        this.volume.gain.value = 0;
        const compressor = this.context.createDynamicsCompressor();
        compressor.threshold.value = -16;
        compressor.ratio.value = 6;
        this.analyser = this.context.createAnalyser();
        this.volume.connect(compressor);
        compressor.connect(this.analyser);
        this.analyser.connect(this.context.destination);
        const context = this.context;
        this.loading = Promise.allSettled(recordings.map(async (recording, index) => {
          const data = Uint8Array.from(atob(recording.base64), (character) => character.charCodeAt(0));
          const buffer = await context.decodeAudioData(data.buffer);
          if (this.context === context && buffer.duration > 0) this.buffers[index] = buffer;
        })).then(() => {
          if (this.context === context && !this.buffers.some(Boolean)) this.fail();
        });
      }
      // Call resume inside the gesture, before waiting for recording decoding.
      if (this.context.state !== "running") this.context.resume().catch(() => {});
    } catch { this.fail(); }
  }

  fail() {
    this.error = "这台设备暂时无法播放录音，仍可甩动游玩";
    this.onError(this.error);
  }

  trigger() {
    // A new swing gesture chooses a new phrase; speed changes keep it intact.
    if (recordings.length > 1) this.stop();
  }

  update(speed, enabled) {
    this.speed = speed;
    this.enabled = enabled;
    if (!this.context || !this.buffers.some(Boolean) || this.context.state !== "running") return;
    const audible = enabled && !this.muted && speed > .65;
    const time = this.context.currentTime;
    const rate = Math.max(.7, Math.min(2, speed / 2.3));
    if (audible && !this.source) {
      const available = this.buffers.map((buffer, index) => buffer ? index : -1).filter((index) => index >= 0);
      const candidates = available.length > 1 ? available.filter((index) => index !== this.lastIndex) : available;
      this.lastIndex = candidates[Math.floor(Math.random() * candidates.length)];
      const source = this.context.createBufferSource();
      source.buffer = this.buffers[this.lastIndex];
      source.loop = recordings.length === 1;
      source.playbackRate.value = rate;
      source.connect(this.volume);
      source.onended = () => {
        if (this.source !== source) return;
        source.disconnect();
        this.source = null;
        this.update(this.speed, this.enabled);
      };
      this.source = source;
      source.start();
    }
    this.volume.gain.setTargetAtTime(audible ? Math.min(.8, (speed - .65) * .55) : 0, time, .06);
    if (this.source) this.source.playbackRate.setTargetAtTime(rate, time, .1);
    if (!audible && this.source && this.volume.gain.value < .005) this.stop();
  }

  stop() {
    if (this.source) {
      this.source.onended = null;
      this.source.stop(); this.source.disconnect(); this.source = null;
    }
    if (this.context) this.volume.gain.setValueAtTime(0, this.context.currentTime);
  }

  suspend() {
    this.enabled = false;
    this.stop();
    if (this.context?.state === "running") this.context.suspend().catch(() => {});
  }
}
