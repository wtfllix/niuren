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
    this.pinned = -1;
    this.playedSeconds = 0;
    this.playbackAt = 0;
    this.phraseGeneration = 0;
  }

  get caption() {
    if (!this.source || !this.enabled || this.muted || this.speed <= .65) return null;
    const captions = recordings[this.lastIndex]?.captions;
    if (!captions?.length) return null;
    const duration = this.source.buffer.duration;
    const cycle = Math.floor(this.playedSeconds / duration);
    const index = Math.min(captions.length - 1, Math.floor(this.playedSeconds % duration / duration * captions.length));
    return { key: `${this.phraseGeneration}:${cycle}:${index}`, text: captions[index] };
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
          if (this.context === context) {
            this.loading = null;
            if (!this.buffers.some(Boolean)) this.fail();
          }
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
    if (this.pinned >= 0) return;
    if (recordings.length > 1) this.stop();
  }

  setPinned(index) {
    const next = Number.isInteger(index) && index >= 0 && index < recordings.length ? index : -1;
    if (next === this.pinned) return;
    this.pinned = next;
    if (next >= 0) this.lastIndex = next;
    // Restart on the chosen phrase right away instead of waiting for the clip to end.
    this.stop();
    if (this.context?.state === "running") this.update(this.speed, this.enabled);
  }

  update(speed, enabled) {
    this.speed = speed;
    this.enabled = enabled;
    if (!this.context || this.loading || !this.buffers.some(Boolean) || this.context.state !== "running") return;
    const audible = enabled && !this.muted && speed > .65;
    const time = this.context.currentTime;
    if (this.source) this.playedSeconds += Math.max(0, time - this.playbackAt) * this.source.playbackRate.value;
    this.playbackAt = time;
    const rate = Math.max(.7, Math.min(2, speed / 2.3));
    if (audible && !this.source) {
      const available = this.buffers.map((buffer, index) => buffer ? index : -1).filter((index) => index >= 0);
      const pinnedIndex = this.pinned >= 0 && available.includes(this.pinned) ? this.pinned : -1;
      let index = pinnedIndex;
      if (index < 0) {
        const candidates = available.length > 1 ? available.filter((candidate) => candidate !== this.lastIndex) : available;
        index = candidates[Math.floor(Math.random() * candidates.length)];
      }
      this.lastIndex = index;
      const source = this.context.createBufferSource();
      source.buffer = this.buffers[index];
      source.loop = pinnedIndex >= 0 || recordings.length === 1;
      source.playbackRate.value = rate;
      source.connect(this.volume);
      source.onended = () => {
        if (this.source !== source) return;
        source.disconnect();
        this.source = null;
        this.update(this.speed, this.enabled);
      };
      this.source = source;
      this.playedSeconds = 0;
      this.phraseGeneration++;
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
