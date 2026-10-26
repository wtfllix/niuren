"use client";
import Image from "next/image";
import { forwardRef, useEffect, useImperativeHandle, useRef, useState, type CSSProperties } from "react";
import { ExternalLink, Pause, Play, Volume2 } from "lucide-react";
import { AmbientPlaylist, INITIAL_PLAYLIST_STATE } from "@/lib/merge-calf/browser/ambient-playlist";
import { AMBIENT_TRACKS, NETEASE_PLAYER } from "@/lib/merge-calf/browser/music-config";
import styles from "./merge-calf.module.css";

type Source = "netease" | "ambient";
export type GameMusicHandle = { startFromGame: () => void };

export const GameMusic = forwardRef<GameMusicHandle, { visible: boolean }>(function GameMusic({ visible }, ref) {
  const embedBox = useRef<HTMLDivElement>(null);
  const audio = useRef<HTMLAudioElement>(null);
  const playlist = useRef<AmbientPlaylist | null>(null);
  const [source, setSource] = useState<Source>("ambient");
  const [state, setState] = useState(INITIAL_PLAYLIST_STATE);
  const [frameState, setFrameState] = useState<"loading" | "loaded" | "unavailable">("loading");
  const [scale, setScale] = useState(1);
  const showFrame = source === "netease" && visible;

  useEffect(() => {
    if (!audio.current) return;
    const player = new AmbientPlaylist(audio.current, setState);
    playlist.current = player;
    return () => { player.dispose(); playlist.current = null; };
  }, []);
  useImperativeHandle(ref, () => ({ startFromGame: () => playlist.current?.startFromGame() }), []);
  useEffect(() => {
    const box = embedBox.current;
    if (!box || !showFrame) return;
    const update = () => setScale(Math.min(1, Math.max(.1, box.clientWidth / 330)));
    update();
    const observer = new ResizeObserver(update); observer.observe(box);
    const timer = window.setTimeout(() => setFrameState((current) => current === "loading" ? "unavailable" : current), 12000);
    return () => { observer.disconnect(); window.clearTimeout(timer); };
  }, [showFrame]);

  function switchSource(next: Source) {
    if (next === source) return;
    playlist.current?.setSelected(next === "ambient");
    setSource(next);
    if (next === "netease") setFrameState("loading");
    else playlist.current?.activate();
  }

  return <>
    <audio ref={audio} preload="none" data-testid="calf-ambient-audio" />
    <div className={styles.sourceSwitch} role="group" aria-label="音乐来源">
      <button type="button" aria-pressed={source === "ambient"} onClick={() => switchSource("ambient")}>氛围音乐</button>
      <button type="button" aria-pressed={source === "netease"} onClick={() => switchSource("netease")}>网易云</button>
    </div>
    <div className={styles.musicContent}>
      {source === "netease" ? <>
        <div ref={embedBox} className={styles.embedBox} style={{ "--embed-scale": scale } as CSSProperties}>
          {showFrame && <iframe title="网易云音乐播放器" frameBorder="no" marginWidth={0} marginHeight={0} width={330} height={450} src={NETEASE_PLAYER} allow="encrypted-media" onLoad={() => setFrameState("loaded")} onError={() => setFrameState("unavailable")} referrerPolicy="strict-origin-when-cross-origin" />}
        </div>
        {frameState === "unavailable" && <p className={styles.musicNote} role="status">播放器加载失败，<a className={styles.musicLink} href={NETEASE_PLAYER} target="_blank" rel="noopener noreferrer">在新窗口打开<ExternalLink size={12} /></a></p>}
      </> : <div className={styles.ambientPlaylist}>
        <div className={styles.ambientNowPlaying}>
          <Image className={styles.ambientNowPlayingArt} src="/images/games/merge-calf/music/cow-eating-watermelon-loop-cropped-v4.webp" alt={`牛崽吃西瓜循环动画，当前歌曲：${AMBIENT_TRACKS[state.index].title}`} width={335} height={305} draggable={false} unoptimized />
          <button type="button" className={styles.musicPlay} aria-label={state.playing ? "暂停氛围音乐" : "播放氛围音乐"} onClick={() => playlist.current?.toggle()}>{state.playing ? <Pause size={16} /> : <Play size={16} />}</button>
          <small role="status">{state.error ? "暂时无法播放，请点击播放重试" : state.playing ? "正在播放 · 列表循环" : "点击播放音乐"}</small>
        </div>
        <ol className={styles.ambientTracks} aria-label="氛围音乐歌单">{AMBIENT_TRACKS.map((track, index) => <li key={track.src}><button type="button" aria-pressed={state.index === index} onClick={() => playlist.current?.select(index)}><span>{index + 1}</span>{track.title}</button></li>)}</ol>
        <label className={styles.ambientVolume}><Volume2 size={15} /><span>音量</span><input type="range" min={0} max={100} step={1} value={Math.round(state.volume * 100)} aria-label="氛围音乐音量" onChange={(event) => playlist.current?.setVolume(Number(event.target.value) / 100)} /><output>{Math.round(state.volume * 100)}%</output></label>
      </div>}
    </div>
  </>;
});
