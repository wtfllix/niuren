import { AMBIENT_INITIAL_VOLUME, AMBIENT_TRACKS } from "./music-config";

export type PlaylistState = { index: number; volume: number; playing: boolean; error: boolean };
export const INITIAL_PLAYLIST_STATE: PlaylistState = { index: 0, volume: AMBIENT_INITIAL_VOLUME, playing: false, error: false };

/** One audio element survives game restarts and narrow-panel open/close. */
export class AmbientPlaylist {
  private index = 0;
  private volume = AMBIENT_INITIAL_VOLUME;
  private selected = true;
  private userPaused = false;
  private started = false;
  private resumeAfterHidden = false;
  private disposed = false;
  private error = false;
  private request = 0;
  private readonly changed = () => this.emit();
  private readonly failed = () => { this.error = true; this.emit(); };
  private readonly ended = () => {
    if (!this.selected || this.userPaused || this.disposed) return;
    this.index = (this.index + 1) % AMBIENT_TRACKS.length;
    this.play();
  };
  private readonly visibility = () => {
    if (document.hidden) {
      this.resumeAfterHidden = !this.audio.paused && this.selected && !this.userPaused;
      this.audio.pause();
    } else if (this.resumeAfterHidden && this.selected && !this.userPaused) {
      this.resumeAfterHidden = false;
      this.play();
    }
  };

  constructor(private readonly audio: HTMLAudioElement, private readonly notify: (state: PlaylistState) => void) {
    audio.volume = this.volume;
    audio.addEventListener("play", this.changed);
    audio.addEventListener("pause", this.changed);
    audio.addEventListener("error", this.failed);
    audio.addEventListener("ended", this.ended);
    document.addEventListener("visibilitychange", this.visibility);
    this.emit();
  }

  private emit() {
    if (!this.disposed) this.notify({ index: this.index, volume: this.volume, playing: !this.audio.paused, error: this.error });
  }

  private play() {
    if (this.disposed || !this.selected || document.hidden) return;
    const request = ++this.request;
    this.started = true; this.error = false;
    const track = AMBIENT_TRACKS[this.index];
    this.audio.volume = this.volume;
    if (this.audio.getAttribute("src") !== track.src) this.audio.src = track.src;
    this.emit();
    // Called from a user gesture or after already-authorized playback, never
    // from mount or a game-HUD effect that might lose mobile user activation.
    void this.audio.play().catch(() => {
      if (!this.disposed && request === this.request) { this.error = true; this.emit(); }
    });
  }

  startFromGame() {
    if (this.selected && !this.userPaused && (!this.started || this.audio.paused)) this.play();
  }

  setSelected(selected: boolean) {
    this.selected = selected;
    if (!selected) { this.request++; this.resumeAfterHidden = false; this.audio.pause(); }
  }

  activate() { this.selected = true; this.userPaused = false; this.play(); }

  select(index: number) {
    if (!Number.isInteger(index) || index < 0 || index >= AMBIENT_TRACKS.length) return;
    this.index = index; this.userPaused = false; this.play();
  }

  toggle() {
    if (this.audio.paused) { this.userPaused = false; this.play(); }
    else { this.userPaused = true; this.request++; this.audio.pause(); }
  }

  setVolume(volume: number) {
    if (!Number.isFinite(volume) || this.disposed) return;
    this.volume = Math.max(0, Math.min(1, volume));
    this.audio.volume = this.volume; this.emit();
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true; this.request++;
    this.audio.removeEventListener("play", this.changed);
    this.audio.removeEventListener("pause", this.changed);
    this.audio.removeEventListener("error", this.failed);
    this.audio.removeEventListener("ended", this.ended);
    document.removeEventListener("visibilitychange", this.visibility);
    this.audio.pause(); this.audio.removeAttribute("src"); this.audio.load();
  }
}
