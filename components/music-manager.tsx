"use client";

import { useId, useState } from "react";
import type { MusicConfig, MusicTrack } from "@/lib/music";

type SaveState = "idle" | "saving" | "saved" | "error";

export function MusicManager({ initialMusic }: { initialMusic: MusicConfig }) {
  const uploadInputId = useId();
  const [config, setConfig] = useState<MusicConfig>(() => structuredClone(initialMusic));
  const [dirty, setDirty] = useState(false);
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [message, setMessage] = useState("");
  const [uploading, setUploading] = useState(false);

  const markChanged = () => {
    setDirty(true);
    setSaveState("idle");
    setMessage("");
  };

  const updateConfig = (update: Partial<MusicConfig>) => {
    setConfig((current) => ({ ...current, ...update }));
    markChanged();
  };

  const updateTrack = (index: number, update: Partial<MusicTrack>) => {
    setConfig((current) => ({
      ...current,
      tracks: current.tracks.map((track, trackIndex) => trackIndex === index ? { ...track, ...update } : track),
    }));
    markChanged();
  };

  const upload = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    setMessage("正在转换为浏览器通用的 MP3……");
    setSaveState("saving");
    try {
      const formData = new FormData();
      formData.set("file", file);
      const response = await fetch("/api/manage/audio", { method: "POST", body: formData });
      const result = await response.json() as { ok?: boolean; path?: string; title?: string; error?: string };
      if (!response.ok || !result.ok || !result.path) throw new Error(result.error ?? "歌曲上传失败。");

      const track: MusicTrack = {
        id: `track_${Date.now().toString(36)}_${crypto.randomUUID().slice(0, 6)}`,
        title: result.title || "新歌曲",
        artist: "",
        src: result.path,
      };
      setConfig((current) => ({ ...current, tracks: [...current.tracks, track] }));
      setDirty(true);
      setSaveState("idle");
      setMessage("歌曲已转换，请填写歌手并点击“保存音乐设置”。");
    } catch (error) {
      setSaveState("error");
      setMessage(error instanceof Error ? error.message : "歌曲上传失败。");
    } finally {
      setUploading(false);
    }
  };

  const save = async () => {
    setSaveState("saving");
    setMessage("正在校验并保存……");
    try {
      const normalized = {
        ...config,
        buttonLabel: config.buttonLabel.trim(),
        emptyText: config.emptyText.trim(),
        tracks: config.tracks.map((track) => ({
          ...track,
          title: track.title.trim(),
          artist: track.artist.trim(),
        })),
      };
      const response = await fetch("/api/manage/music", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(normalized),
      });
      const result = await response.json() as { ok?: boolean; music?: MusicConfig; error?: string };
      if (!response.ok || !result.ok || !result.music) throw new Error(result.error ?? "保存失败。");
      setConfig(result.music);
      setDirty(false);
      setSaveState("saved");
      setMessage("已保存。刷新正式页面即可看到新的播放列表。");
    } catch (error) {
      setSaveState("error");
      setMessage(error instanceof Error ? error.message : "保存失败。");
    }
  };

  return (
    <section className="music-manager">
      <div className="manager-toolbar">
        <div>
          <strong>右下角音乐播放器</strong>
          <span>{dirty ? "有尚未保存的修改" : `${config.tracks.length} 首歌曲，内容已同步`}</span>
        </div>
        <div className="manager-toolbar-actions">
          <label className={`manager-audio-upload ${uploading ? "is-disabled" : ""}`} htmlFor={uploadInputId}>
            {uploading ? "正在转换…" : "＋ 上传歌曲"}
          </label>
          <input
            id={uploadInputId}
            type="file"
            accept="audio/mpeg,audio/mp4,audio/x-m4a,audio/ogg,audio/wav,.mp3,.m4a,.ogg,.wav"
            disabled={uploading}
            onChange={(event) => {
              void upload(event.target.files?.[0]);
              event.target.value = "";
            }}
          />
          <button className="manager-save" type="button" onClick={() => void save()} disabled={saveState === "saving" || uploading}>
            {saveState === "saving" && !uploading ? "保存中…" : "保存音乐设置"}
          </button>
        </div>
      </div>

      {message ? <p className={`manager-message is-${saveState}`} role="status">{message}</p> : null}

      <section className="manager-form-section">
        <header><span>01</span><div><h2>播放器设置</h2><p>可随时关闭播放器，播放列表不会丢失。</p></div></header>
        <div className="manager-form-grid">
          <label className="manager-checkbox"><input type="checkbox" checked={config.enabled} onChange={(event) => updateConfig({ enabled: event.target.checked })} /><span>在网站右下角显示播放器</span></label>
          <label><span>按钮文字</span><input value={config.buttonLabel} maxLength={30} onChange={(event) => updateConfig({ buttonLabel: event.target.value })} /></label>
          <label><span>没有歌曲时的文字</span><input value={config.emptyText} maxLength={30} onChange={(event) => updateConfig({ emptyText: event.target.value })} /></label>
        </div>
      </section>

      <section className="manager-form-section">
        <header><span>02</span><div><h2>播放列表</h2><p>上传后会自动转换为兼容性更好的 MP3，单个文件最大 60MB。</p></div></header>
        <div className="manager-track-list">
          {config.tracks.map((track, index) => (
            <article className="manager-track" key={track.id}>
              <div className="manager-track-number">{String(index + 1).padStart(2, "0")}</div>
              <div className="manager-track-fields">
                <label><span>歌曲名</span><input value={track.title} maxLength={100} onChange={(event) => updateTrack(index, { title: event.target.value })} /></label>
                <label><span>歌手</span><input value={track.artist} maxLength={80} placeholder="可以留空" onChange={(event) => updateTrack(index, { artist: event.target.value })} /></label>
                <small>{track.src}</small>
              </div>
              <audio controls preload="none" src={track.src}>你的浏览器不支持音频播放。</audio>
              <button
                className="manager-remove-track"
                type="button"
                onClick={() => {
                  if (!window.confirm(`从播放列表移除“${track.title}”吗？原音频文件会保留。`)) return;
                  updateConfig({ tracks: config.tracks.filter((_, trackIndex) => trackIndex !== index) });
                }}
              >移除</button>
            </article>
          ))}
          {!config.tracks.length ? <p className="manager-no-videos">还没有歌曲，点击右上角“上传歌曲”即可。</p> : null}
        </div>
      </section>
    </section>
  );
}
