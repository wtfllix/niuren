import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { clips } = vi.hoisted(() => ({ clips: [] }));
vi.mock("../public/games/swing/recordings.js", () => ({ recordings: clips }));
import { Voice } from "../public/games/swing/audio.js";

const parameter = () => ({ value: 0, setTargetAtTime(value) { this.value = value; }, setValueAtTime(value) { this.value = value; } });
const node = () => ({ connect() {}, disconnect() {} });

class AudioContextStub {
  static outcomes = [];
  constructor() { this.state = "suspended"; this.currentTime = 0; this.sources = []; }
  createGain() { return { ...node(), gain: parameter() }; }
  createDynamicsCompressor() { return { ...node(), threshold: parameter(), ratio: parameter() }; }
  createAnalyser() { return node(); }
  resume() { this.state = "running"; return Promise.resolve(); }
  suspend() { this.state = "suspended"; return Promise.resolve(); }
  decodeAudioData() {
    const outcome = AudioContextStub.outcomes.shift();
    return outcome instanceof Error ? Promise.reject(outcome) : Promise.resolve(outcome);
  }
  createBufferSource() {
    const source = { ...node(), playbackRate: parameter(), start: vi.fn(), stop: vi.fn(), onended: null };
    this.sources.push(source);
    return source;
  }
}

function prepare(count) {
  clips.splice(0, clips.length, ...Array.from({ length: count }, (_, index) => ({ id: String(index), base64: "AA==" })));
  AudioContextStub.outcomes = clips.map((_, index) => ({ duration: index + 1 }));
  const error = vi.fn();
  return { voice: new Voice(error), error };
}

beforeEach(() => vi.stubGlobal("window", { AudioContext: AudioContextStub }));
afterEach(() => vi.unstubAllGlobals());

describe("swing voice playlist", () => {
  it("waits for each clip to end and never repeats consecutive clips", async () => {
    const { voice } = prepare(3);
    voice.unlock(); await voice.loading;
    voice.update(2.3, true);
    for (let i = 0; i < 12; i++) {
      const previous = voice.source;
      expect(previous.loop).toBe(false);
      voice.update(3, true);
      expect(voice.source).toBe(previous);
      previous.onended();
      expect(voice.source.buffer).not.toBe(previous.buffer);
    }
  });

  it("preserves continuous looping when only one recording exists", async () => {
    const { voice } = prepare(1);
    voice.unlock(); await voice.loading; voice.update(2.3, true);
    expect(voice.source.loop).toBe(true);
  });

  it("selects another phrase on a new swing gesture without overlapping", async () => {
    const { voice } = prepare(3);
    voice.unlock(); await voice.loading; voice.update(2.3, true);
    const previous = voice.source;
    voice.trigger();
    expect(previous.stop).toHaveBeenCalledTimes(1);
    expect(previous.onended).toBeNull();
    expect(voice.source).toBeNull();
    voice.update(2.3, true);
    expect(voice.source.buffer).not.toBe(previous.buffer);
  });

  it("cannot restart from a late ended event after suspension", async () => {
    const { voice } = prepare(2);
    voice.unlock(); await voice.loading; voice.update(2.3, true);
    const lateEnd = voice.source.onended;
    voice.suspend();
    lateEnd();
    expect(voice.context.state).toBe("suspended");
    expect(voice.source).toBeNull();
    expect(voice.context.sources).toHaveLength(1);
  });

  it("preserves the current clip while changing speed and stops when muted", async () => {
    const { voice } = prepare(2);
    voice.unlock(); await voice.loading; voice.update(.7, true);
    const source = voice.source;
    expect(source.playbackRate.value).toBe(.7);
    voice.update(20, true);
    expect(voice.source).toBe(source);
    expect(source.playbackRate.value).toBe(2);
    voice.muted = true; voice.stop();
    voice.update(3, true);
    expect(voice.source).toBeNull();
  });

  it("skips a failed recording and keeps playing the usable one", async () => {
    const { voice, error } = prepare(2);
    AudioContextStub.outcomes[0] = new Error("Bad recording");
    voice.unlock(); await voice.loading; voice.update(2.3, true);
    const duration = voice.source.buffer.duration;
    voice.source.onended();
    expect(voice.source.buffer.duration).toBe(duration);
    expect(error).not.toHaveBeenCalled();
  });

  it("reports an error once when every recording fails", async () => {
    const { voice, error } = prepare(2);
    AudioContextStub.outcomes = [new Error("bad"), new Error("bad")];
    voice.unlock(); await voice.loading; voice.update(2.3, true);
    expect(voice.source).toBeNull();
    expect(error).toHaveBeenCalledTimes(1);
  });
});
