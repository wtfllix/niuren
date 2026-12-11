"use client";

import { useId, useState } from "react";
import { ContentHistoryPanel } from "@/components/manage/content-history-panel";
import { useLocalEditor } from "@/components/manage/use-local-editor";
import type { MusicConfig, MusicTrack } from "@/lib/music";

type SaveState = "idle" | "saving" | "saved" | "warning" | "error";

type AudioUploadResult = {
  ok?: boolean;
  path?: string;
  title?: string;
  error?: string;
};

const MAX_TRACKS = 100;
const DEFAULT_ARTIST = "苏的CD机";

export function MusicManager({ initialMusic, initialVersion }: { initialMusic: MusicConfig; initialVersion: string }) {
  const editor = useLocalEditor(initialVersion);
  const uploadInputId = useId();
  const [config, setConfig] = useState<MusicConfig>(() => structuredClone(initialMusic));
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [message, setMessage] = useState("");
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState({ current: 0, total: 0 });

  const markChanged = () => {
    editor.markChanged();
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

  const upload = async (files: File[]) => {
    if (!files.length) return;
    const availableSlots = Math.max(0, MAX_TRACKS - config.tracks.length);
    if (!availableSlots) {
      setSaveState("error");
      setMessage(`播放列表最多保存 ${MAX_TRACKS} 首歌曲。`);
      return;
    }
    const selectedFiles = files.slice(0, availableSlots);
    const skippedCount = files.length - selectedFiles.length;
    setUploading(true);
    setUploadProgress({ current: 1, total: selectedFiles.length });
    setSaveState("saving");
    const uploadedTracks: MusicTrack[] = [];
    const failures: string[] = [];
    try {
      for (const [index, file] of selectedFiles.entries()) {
        setUploadProgress({ current: index + 1, total: selectedFiles.length });
        setMessage(`正在处理 ${index + 1}/${selectedFiles.length}：${file.name}`);
        try {
          const formData = new FormData();
          formData.set("file", file);
          const response = await fetch("/api/manage/audio", { method: "POST", body: formData });
          const result = await response.json() as AudioUploadResult;
          if (!response.ok || !result.ok || !result.path) {
            throw new Error(result.error ?? "歌曲上传失败。");
          }
          uploadedTracks.push({
            id: `track_${Date.now().toString(36)}_${crypto.randomUUID().slice(0, 6)}`,
            title: result.title || "新歌曲",
            artist: DEFAULT_ARTIST,
            src: result.path,
          });
        } catch (error) {
          const reason = error instanceof Error ? error.message : "上传失败";
          failures.push(`${file.name}（${reason}）`);
        }
      }

      if (uploadedTracks.length) {
        setConfig((current) => ({ ...current, tracks: [...current.tracks, ...uploadedTracks] }));
        editor.markChanged();
      }

      const summary = [`成功 ${uploadedTracks.length} 首`];
      if (failures.length) summary.push(`失败 ${failures.length} 首：${failures.slice(0, 3).join("、")}${failures.length > 3 ? "……" : ""}`);
      if (skippedCount) summary.push(`另有 ${skippedCount} 首因达到 ${MAX_TRACKS} 首上限未处理`);
      summary.push(uploadedTracks.length ? "请补充歌手并保存音乐设置。" : "请检查文件后重试。");
      setSaveState(failures.length || skippedCount ? (uploadedTracks.length ? "warning" : "error") : "idle");
      setMessage(summary.join("；"));
    } finally {
      setUploading(false);
      setUploadProgress({ current: 0, total: 0 });
    }
  };

  const save = async () => {
    const savedRevision = editor.beginSave();
    setSaveState("saving");
    setMessage("正在校验并保存……");
    try {
      const normalized = {
        ...config,
        buttonLabel: config.buttonLabel.trim(),
        emptyText: config.emptyText.trim(),
        neteaseEmbedUrl: config.neteaseEmbedUrl.trim(),
        tracks: config.tracks.map((track) => ({
          ...track,
          title: track.title.trim(),
          artist: track.artist.trim(),
        })),
      };
      const response = await fetch("/api/manage/music", {
        method: "POST",
        headers: { "Content-Type": "application/json", "If-Match": `"${editor.version}"` },
        body: JSON.stringify(normalized),
      });
      const result = await response.json() as { ok?: boolean; music?: MusicConfig; error?: string; version?: string };
      if (!response.ok || !result.ok || !result.music || !result.version) throw new Error(result.error ?? "保存失败。");
      const stillClean = editor.completeSave(savedRevision, result.version);
      if (stillClean) setConfig(result.music);
      setSaveState(stillClean ? "saved" : "warning");
      setMessage(stillClean ? "音乐设置已保存到本地文件。素材已上传，线上仍需部署后才更新。" : "文件已保存，但保存期间继续编辑的内容仍未保存。请再次保存。");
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
          <span>{editor.dirty ? "有尚未保存的修改" : `${config.tracks.length} 首歌曲，内容已同步`}</span>
        </div>
        <div className="manager-toolbar-actions">
          <label className={`manager-audio-upload ${uploading ? "is-disabled" : ""}`} htmlFor={uploadInputId}>
            {uploading ? `正在转换 ${uploadProgress.current}/${uploadProgress.total}` : "＋ 批量上传歌曲"}
          </label>
          <input
            id={uploadInputId}
            type="file"
            multiple
            accept="audio/mpeg,audio/mp4,audio/x-m4a,audio/ogg,audio/wav,.mp3,.m4a,.ogg,.wav"
            disabled={uploading}
            onChange={(event) => {
              void upload(Array.from(event.target.files ?? []));
              event.target.value = "";
            }}
          />
          <button className="manager-save" type="button" onClick={() => void save()} disabled={saveState === "saving" || uploading}>
            {saveState === "saving" && !uploading ? "保存中…" : "保存音乐设置"}
          </button>
        </div>
      </div>

      {message ? <p className={`manager-message is-${saveState}`} role="status">{message}</p> : null}
      <ContentHistoryPanel file="music.json" version={editor.version} disabled={saveState === "saving" || uploading} onRestored={(version) => { editor.completeSave(editor.beginSave(), version); window.location.reload(); }} />

      <section className="manager-form-section">
        <header><span>01</span><div><h2>播放器设置</h2><p>可随时关闭播放器，播放列表不会丢失。</p></div></header>
        <div className="manager-form-grid">
          <label className="manager-checkbox"><input type="checkbox" checked={config.enabled} onChange={(event) => updateConfig({ enabled: event.target.checked })} /><span>在网站右下角显示播放器</span></label>
          <label><span>按钮文字</span><input value={config.buttonLabel} maxLength={30} onChange={(event) => updateConfig({ buttonLabel: event.target.value })} /></label>
          <label><span>没有歌曲时的文字</span><input value={config.emptyText} maxLength={30} onChange={(event) => updateConfig({ emptyText: event.target.value })} /></label>
          <label className="manager-field-wide"><span>网易云播放器地址</span><input type="url" value={config.neteaseEmbedUrl} maxLength={500} placeholder="https://music.163.com/outchain/player?..." onChange={(event) => updateConfig({ neteaseEmbedUrl: event.target.value })} /><small>粘贴网易云音乐“生成外链播放器”得到的地址，保存后播放器内会出现网易云切换入口。</small></label>
        </div>
      </section>

      <section className="manager-form-section">
        <header><span>02</span><div><h2>播放列表</h2><p>可一次选择多首，系统会逐首转换为 MP3；单个文件最大 60MB。</p></div></header>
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
          {!config.tracks.length ? <p className="manager-no-videos">还没有歌曲，点击右上角“批量上传歌曲”即可。</p> : null}
        </div>
      </section>
    </section>
  );
}
