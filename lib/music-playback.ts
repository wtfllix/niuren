/** Stop and release a route-owned source, including still-referenced detached nodes. */
export function releaseAudio(audio: HTMLAudioElement | null) {
  if (!audio) return;
  audio.pause(); audio.removeAttribute("src"); audio.load();
}
