"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import type { MusicTrack } from "@/lib/music";

type MusicPlayerProps = {
  enabled: boolean;
  buttonLabel: string;
  emptyText: string;
  tracks: MusicTrack[];
};

const MOBILE_PLAYBACK_QUERY = "(max-width: 760px), (max-width: 900px) and (pointer: coarse)";

function mobilePlaybackBlocked() {
  return typeof window !== "undefined" && window.matchMedia(MOBILE_PLAYBACK_QUERY).matches;
}

function chooseRandomTrack(length: number, currentIndex: number | null) {
  if (length <= 1) return 0;
  let nextIndex = Math.floor(Math.random() * length);
  if (nextIndex === currentIndex) nextIndex = (nextIndex + 1) % length;
  return nextIndex;
}

function PlayPauseIcon({ playing }: { playing: boolean }) {
  return playing ? (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <rect x="6.5" y="5" width="4" height="14" rx="1" />
      <rect x="13.5" y="5" width="4" height="14" rx="1" />
    </svg>
  ) : (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M8 5.8v12.4c0 .9 1 1.4 1.7.9l8.4-6.2a1.1 1.1 0 0 0 0-1.8L9.7 4.9A1.1 1.1 0 0 0 8 5.8Z" />
    </svg>
  );
}

function ShuffleIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4 7h2.8c4.7 0 5.8 10 10.4 10H20" />
      <path d="m17 14 3 3-3 3" />
      <path d="M4 17h2.8c1.7 0 2.9-1.4 4-3.2" />
      <path d="M14.2 8.9C15 7.8 16 7 17.2 7H20" />
      <path d="m17 4 3 3-3 3" />
    </svg>
  );
}

export function MusicPlayer({ enabled, buttonLabel, emptyText, tracks }: MusicPlayerProps) {
  const pathname = usePathname();
  const audioRef = useRef<HTMLAudioElement>(null);
  const autoplayAttemptedRef = useRef(false);
  const waitingForInteractionRef = useRef(false);
  const resumeAfterLeavingRef = useRef(false);
  const [currentIndex, setCurrentIndex] = useState<number | null>(null);
  const [viewPreference, setViewPreference] = useState<{ pathname: string; expanded: boolean } | null>(null);
  const [playing, setPlaying] = useState(false);
  const [volume, setVolume] = useState(0.2);
  const [error, setError] = useState("");
  const expanded = viewPreference?.pathname === pathname
    ? viewPreference.expanded
    : pathname !== "/ranking";
  const setExpanded = (nextExpanded: boolean) => {
    setViewPreference({ pathname, expanded: nextExpanded });
  };

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      if (autoplayAttemptedRef.current) return;
      autoplayAttemptedRef.current = true;

      const audio = audioRef.current;
      if (!audio) return;
      audio.volume = 0.2;
      if (!enabled || !tracks.length || mobilePlaybackBlocked()) return;

      const nextIndex = chooseRandomTrack(tracks.length, null);
      setCurrentIndex(nextIndex);
      audio.src = tracks[nextIndex].src;
      audio.load();
      void audio.play().catch(() => {
        waitingForInteractionRef.current = true;
        setPlaying(false);
        setError("点击页面任意位置即可开始播放。");
      });
    });

    return () => window.cancelAnimationFrame(frame);
  }, [enabled, tracks]);

  useEffect(() => {
    const resumeAfterInteraction = (event: Event) => {
      if (!waitingForInteractionRef.current) return;
      if (mobilePlaybackBlocked()) {
        waitingForInteractionRef.current = false;
        return;
      }
      const target = event.target;
      if (target instanceof Element && target.closest(".music-player")) return;

      const audio = audioRef.current;
      if (!audio) return;
      waitingForInteractionRef.current = false;
      setError("");
      void audio.play().catch(() => {
        waitingForInteractionRef.current = true;
        setError("请点击播放器的播放键开始。");
      });
    };

    document.addEventListener("pointerdown", resumeAfterInteraction, { passive: true });
    document.addEventListener("keydown", resumeAfterInteraction);
    return () => {
      document.removeEventListener("pointerdown", resumeAfterInteraction);
      document.removeEventListener("keydown", resumeAfterInteraction);
    };
  }, []);

  useEffect(() => {
    const pauseWhenLeaving = () => {
      const audio = audioRef.current;
      if (audio && !audio.paused) {
        resumeAfterLeavingRef.current = true;
        audio.pause();
      }
      waitingForInteractionRef.current = false;
    };
    const resumeWhenReturning = () => {
      if (!resumeAfterLeavingRef.current) return;
      if (mobilePlaybackBlocked()) {
        resumeAfterLeavingRef.current = false;
        return;
      }
      const audio = audioRef.current;
      resumeAfterLeavingRef.current = false;
      if (!audio) return;
      setError("");
      void audio.play().catch(() => {
        setError("自动继续播放失败，请点击播放键继续。");
      });
    };
    const handleVisibilityChange = () => {
      if (document.hidden) pauseWhenLeaving();
      else resumeWhenReturning();
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("pagehide", pauseWhenLeaving);
    window.addEventListener("pageshow", resumeWhenReturning);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("pagehide", pauseWhenLeaving);
      window.removeEventListener("pageshow", resumeWhenReturning);
    };
  }, []);

  useEffect(() => {
    const mobileQuery = window.matchMedia(MOBILE_PLAYBACK_QUERY);
    const stopMobilePlayback = () => {
      if (!mobileQuery.matches) return;
      resumeAfterLeavingRef.current = false;
      waitingForInteractionRef.current = false;
      const audio = audioRef.current;
      if (audio && !audio.paused) audio.pause();
    };

    stopMobilePlayback();
    mobileQuery.addEventListener("change", stopMobilePlayback);
    return () => mobileQuery.removeEventListener("change", stopMobilePlayback);
  }, []);

  if (!enabled) return null;

  const playRandom = () => {
    if (!tracks.length || mobilePlaybackBlocked()) return;
    const nextIndex = chooseRandomTrack(tracks.length, currentIndex);
    const audio = audioRef.current;
    if (!audio) return;

    setCurrentIndex(nextIndex);
    setExpanded(true);
    setError("");
    audio.src = tracks[nextIndex].src;
    audio.load();
    void audio.play().catch(() => {
      waitingForInteractionRef.current = true;
      setPlaying(false);
      setError("点击页面任意位置即可开始播放。");
    });
  };

  const togglePlayback = () => {
    if (mobilePlaybackBlocked()) return;
    const audio = audioRef.current;
    if (!audio || currentIndex === null) {
      playRandom();
      return;
    }
    if (audio.paused) {
      waitingForInteractionRef.current = false;
      setError("");
      void audio.play().catch(() => setError("播放失败，请检查歌曲文件。"));
    } else {
      audio.pause();
    }
  };

  const currentTrack = currentIndex === null ? null : tracks[currentIndex];

  return (
    <aside className="music-player" aria-label="音乐播放器">
      <audio
        ref={audioRef}
        preload="auto"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={playRandom}
        onError={() => setError("歌曲加载失败，请检查文件。")}
      />

      {!expanded ? (
        <button
          className="music-launcher"
          type="button"
          onClick={playRandom}
          disabled={!tracks.length}
          title={tracks.length ? buttonLabel : emptyText}
        >
          <span className="music-disc" aria-hidden="true">♫</span>
          <span>{tracks.length ? buttonLabel : emptyText}</span>
        </button>
      ) : (
        <div className="music-panel">
          <button className="music-collapse" type="button" onClick={() => setExpanded(false)} aria-label="收起音乐播放器">×</button>
          <div className={`music-disc large ${playing ? "is-playing" : ""}`} aria-hidden="true">♫</div>
          <div className="music-now-playing">
            <small>{currentTrack ? "NOW PLAYING" : "RANDOM PLAYER"}</small>
            <strong>{currentTrack?.title ?? (tracks.length ? "随机播放" : emptyText)}</strong>
            {currentTrack?.artist ? <span>{currentTrack.artist}</span> : tracks.length ? <span>点击播放键开始</span> : null}
          </div>
          <div className="music-controls">
            <button className="music-play-button" type="button" onClick={togglePlayback} aria-label={playing ? "暂停" : "播放"}>
              <PlayPauseIcon playing={playing} />
            </button>
            <button className="music-shuffle-button" type="button" onClick={playRandom} aria-label="随机切换下一首">
              <ShuffleIcon />
            </button>
          </div>
          <label className="music-volume">
            <span aria-hidden="true">♪</span>
            <input
              type="range"
              min="0"
              max="1"
              step="0.01"
              value={volume}
              aria-label={`音量 ${Math.round(volume * 100)}%`}
              onChange={(event) => {
                const nextVolume = Number(event.target.value);
                setVolume(nextVolume);
                if (audioRef.current) audioRef.current.volume = nextVolume;
              }}
            />
            <output>{Math.round(volume * 100)}%</output>
          </label>
          {error ? <p role="status">{error}</p> : null}
        </div>
      )}
    </aside>
  );
}
