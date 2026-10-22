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
  it("waits for a saved fixed voice to finish decoding before starting playback", async () => {
    const { voice } = prepare(2);
    let finishDecoding;
    AudioContextStub.outcomes[0] = new Promise((resolve) => { finishDecoding = resolve; });
    voice.setPinned(0);
    voice.unlock();
    await Promise.resolve(); await Promise.resolve();
    voice.update(2.3, true);
    expect(voice.source).toBeNull();
    finishDecoding({ duration: 1 });
    await voice.loading;
    voice.update(2.3, true);
    expect(voice.source.buffer.duration).toBe(1);
    expect(voice.source.loop).toBe(true);
  });

  it("advances user captions with variable playback speed and repeats them on a loop", async () => {
    const { voice } = prepare(1);
    clips[0].captions = ["我下了", "我受不了了"];
    voice.unlock(); await voice.loading;
    voice.update(2.3, true);
    const first = voice.caption;
    expect(first.text).toBe("我下了");
    voice.context.currentTime = .2;
    voice.update(4.6, true);
    expect(voice.caption.text).toBe("我下了");
    voice.context.currentTime = .4;
    voice.update(4.6, true);
    expect(voice.caption.text).toBe("我受不了了");
    voice.context.currentTime = .65;
    voice.update(4.6, true);
    expect(voice.caption.text).toBe("我下了");
    expect(voice.caption.key).not.toBe(first.key);
    voice.muted = true;
    expect(voice.caption).toBeNull();
    voice.muted = false;
    voice.suspend();
    expect(voice.caption).toBeNull();
  });

  it("resets captions to the selected recording when switching fixed voices", async () => {
    const { voice } = prepare(2);
    clips[0].captions = ["我下了", "我受不了了"];
    clips[1].captions = ["太狂咯", "I got ring", "下游戏"];
    voice.setPinned(0);
    voice.unlock(); await voice.loading;
    voice.update(2.3, true);
    voice.context.currentTime = .7;
    voice.update(2.3, true);
    expect(voice.caption.text).toBe("我受不了了");
    voice.setPinned(1);
    expect(voice.caption.text).toBe("太狂咯");
  });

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

describe("fixed voice playback", () => {
  it("keeps one pinned phrase looping instead of rotating", async () => {
    const { voice } = prepare(3);
    voice.unlock(); await voice.loading;
    voice.setPinned(1);
    voice.update(2.3, true);
    expect(voice.source.buffer.duration).toBe(2);
    expect(voice.source.loop).toBe(true);
    voice.source.onended();
    expect(voice.source.buffer.duration).toBe(2);
  });

  it("switches to the pinned phrase as soon as it is chosen", async () => {
    const { voice } = prepare(3);
    voice.unlock(); await voice.loading; voice.update(2.3, true);
    const previous = voice.source;
    voice.setPinned(2);
    expect(previous.stop).toHaveBeenCalledTimes(1);
    expect(voice.source.buffer.duration).toBe(3);
    expect(voice.source.loop).toBe(true);
  });

  it("keeps the current phrase when a new gesture starts while pinned", async () => {
    const { voice } = prepare(3);
    voice.unlock(); await voice.loading; voice.update(2.3, true);
    voice.setPinned(0);
    const pinnedSource = voice.source;
    voice.trigger();
    expect(voice.source).toBe(pinnedSource);
    expect(pinnedSource.stop).not.toHaveBeenCalled();
  });

  it("returns to the rotating playlist when unpinned", async () => {
    const { voice } = prepare(3);
    voice.unlock(); await voice.loading;
    voice.setPinned(2);
    voice.update(2.3, true);
    voice.setPinned(-1);
    expect(voice.source.loop).toBe(false);
    // lastIndex stays on the previously pinned clip, so rotation skips it once.
    expect([1, 2]).toContain(voice.source.buffer.duration);
  });

  it("applies a choice made before the audio context exists", async () => {
    const { voice } = prepare(3);
    voice.setPinned(2);
    voice.unlock(); await voice.loading;
    voice.update(2.3, true);
    expect(voice.source.buffer.duration).toBe(3);
    expect(voice.source.loop).toBe(true);
  });

  it("falls back to a decoded phrase when the pinned one failed", async () => {
    const { voice, error } = prepare(2);
    AudioContextStub.outcomes[1] = new Error("Bad recording");
    voice.unlock(); await voice.loading;
    voice.setPinned(1);
    voice.update(2.3, true);
    expect(voice.source.buffer.duration).toBe(1);
    expect(voice.source.loop).toBe(false);
    expect(error).not.toHaveBeenCalled();
  });
});
