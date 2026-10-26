import { afterEach, describe, expect, it, vi } from "vitest";
import { AmbientPlaylist, type PlaylistState } from "@/lib/merge-calf/browser/ambient-playlist";
import { AMBIENT_TRACKS } from "@/lib/merge-calf/browser/music-config";

class FakeAudio extends EventTarget {
  paused = true;
  volume = 1;
  src = "";
  play = vi.fn(async () => { this.paused = false; this.dispatchEvent(new Event("play")); });
  pause = vi.fn(() => { this.paused = true; this.dispatchEvent(new Event("pause")); });
  load = vi.fn();
  getAttribute() { return this.src || null; }
  removeAttribute() { this.src = ""; }
}
function setup() {
  const doc = Object.assign(new EventTarget(), { hidden: false });
  vi.stubGlobal("document", doc);
  const audio = new FakeAudio();
  const states: PlaylistState[] = [];
  const notify = vi.fn((state: PlaylistState) => states.push(state));
  const player = new AmbientPlaylist(audio as unknown as HTMLAudioElement, notify);
  return { player, audio, doc, states, notify };
}
afterEach(() => vi.unstubAllGlobals());

describe("game ambient playlist", () => {
  it("starts at 20 percent only after Start and does not restart a manually paused or deselected player", () => {
    const { player, audio } = setup();
    expect(audio.volume).toBe(.2); expect(audio.src).toBe(""); expect(audio.play).not.toHaveBeenCalled();
    player.startFromGame(); expect(audio.play).toHaveBeenCalledOnce(); expect(audio.src).toBe(AMBIENT_TRACKS[0].src);
    player.startFromGame(); expect(audio.play).toHaveBeenCalledOnce();
    player.toggle(); player.startFromGame(); expect(audio.play).toHaveBeenCalledOnce();
    player.toggle(); expect(audio.play).toHaveBeenCalledTimes(2);
    player.setSelected(false); player.startFromGame(); expect(audio.paused).toBe(true); expect(audio.play).toHaveBeenCalledTimes(2);
    player.activate(); expect(audio.play).toHaveBeenCalledTimes(3); player.dispose();
  });

  it("cycles all three songs, changes track and volume, and resumes after a hidden tab only when appropriate", () => {
    const { player, audio, doc } = setup();
    player.startFromGame();
    for (const index of [1, 2, 0]) { audio.paused = true; audio.dispatchEvent(new Event("ended")); expect(audio.src).toBe(AMBIENT_TRACKS[index].src); }
    player.select(2); expect(audio.src).toBe(AMBIENT_TRACKS[2].src);
    player.setVolume(.55); expect(audio.volume).toBe(.55);
    player.setVolume(2); expect(audio.volume).toBe(1);
    player.setVolume(Number.NaN); expect(audio.volume).toBe(1);
    doc.hidden = true; doc.dispatchEvent(new Event("visibilitychange")); expect(audio.paused).toBe(true);
    doc.hidden = false; doc.dispatchEvent(new Event("visibilitychange")); expect(audio.paused).toBe(false);
    player.toggle(); const count = audio.play.mock.calls.length;
    doc.hidden = true; doc.dispatchEvent(new Event("visibilitychange"));
    doc.hidden = false; doc.dispatchEvent(new Event("visibilitychange")); expect(audio.play).toHaveBeenCalledTimes(count);
    player.dispose(); expect(audio.src).toBe(""); expect(audio.paused).toBe(true);
    audio.dispatchEvent(new Event("ended")); player.startFromGame(); expect(audio.play).toHaveBeenCalledTimes(count);
  });

  it("reports playback failure without rejecting gameplay and ignores stale failures after disposal", async () => {
    const { player, audio, states, notify } = setup();
    audio.play.mockRejectedValue(new Error("blocked")); player.startFromGame();
    await vi.waitFor(() => expect(states.at(-1)?.error).toBe(true));
    player.toggle(); player.dispose(); const calls = notify.mock.calls.length;
    await Promise.resolve(); expect(notify).toHaveBeenCalledTimes(calls);
  });
});
