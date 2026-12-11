"use client";

import Image from "next/image";
import { useId, useMemo, useState } from "react";
import { BilibiliImporter } from "@/components/bilibili-importer";
import { ContentHistoryPanel } from "@/components/manage/content-history-panel";
import { useLocalEditor } from "@/components/manage/use-local-editor";
import type { Video, VideoReference } from "@/lib/types";

type SaveState = "idle" | "saving" | "saved" | "warning" | "error";
const PAGE_SIZE = 10;

function VideoCoverField({
  video,
  disabled,
  onBusyChange,
  onChange,
}: {
  video: Video;
  disabled?: boolean;
  onBusyChange: (busy: boolean) => void;
  onChange: (path?: string) => void;
}) {
  const inputId = useId();
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const upload = async (file?: File) => {
    if (!file || uploading) return;
    setUploading(true);
    onBusyChange(true);
    setError("");
    try {
      const data = new FormData();
      data.set("file", file);
      data.set("slug", video.id.toLowerCase().replaceAll("_", "-"));
      data.set("name", "cover");
      data.set("collection", "videos");
      const response = await fetch("/api/manage/images", { method: "POST", body: data });
      const result = await response.json() as { ok?: boolean; path?: string; error?: string };
      if (!response.ok || !result.path) throw new Error(result.error ?? "上传失败。");
      onChange(result.path);
    } catch (uploadError) {
      setError(uploadError instanceof Error ? uploadError.message : "上传失败。");
    } finally {
      setUploading(false);
      onBusyChange(false);
    }
  };
  return (
    <div className="manager-image-field manager-field-wide">
      <div className="manager-image-preview">{video.coverImage ? <Image src={video.coverImage} alt="" fill sizes="150px" unoptimized /> : <span>暂无封面</span>}</div>
      <div className="manager-image-controls">
        <strong>视频封面</strong>
        <div>
          <label className="manager-upload-button" htmlFor={inputId}>{uploading ? "上传中…" : "选择图片"}</label>
          <input id={inputId} type="file" accept="image/jpeg,image/png,image/webp,image/avif" disabled={uploading || disabled} onChange={(event) => void upload(event.target.files?.[0])} />
          {video.coverImage ? <button type="button" disabled={disabled} onClick={() => onChange(undefined)}>清除</button> : null}
        </div>
        <input value={video.coverImage ?? ""} disabled={disabled} onChange={(event) => onChange(event.target.value || undefined)} />
        {error ? <em>{error}</em> : <small>上传封面后仍需保存视频库；线上要等部署后更新。</small>}
      </div>
    </div>
  );
}

export function VideosManager({
  initialVideos,
  initialVersion,
  initialReferences,
}: {
  initialVideos: Video[];
  initialVersion: string;
  initialReferences: VideoReference[];
}) {
  const editor = useLocalEditor(initialVersion);
  const [items, setItems] = useState<Video[]>(() => structuredClone(initialVideos));
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [message, setMessage] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [references] = useState<VideoReference[]>(() => structuredClone(initialReferences));
  const [busyAssets, setBusyAssets] = useState<Set<string>>(() => new Set());
  const [importing, setImporting] = useState(false);
  const referencesByVideo = useMemo(() => {
    const map = new Map<string, VideoReference[]>();
    references.forEach((reference) => map.set(reference.videoId, [...(map.get(reference.videoId) ?? []), reference]));
    return map;
  }, [references]);
  const normalizedQuery = query.trim().toLowerCase();
  const filtered = items.filter((video) => !normalizedQuery
    || video.title.toLowerCase().includes(normalizedQuery)
    || video.bvid.toLowerCase().includes(normalizedQuery)
    || (video.description ?? "").toLowerCase().includes(normalizedQuery));
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const visible = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);
  const hasBusyAsset = busyAssets.size > 0;

  const markChanged = (nextMessage?: string) => {
    editor.markChanged();
    setSaveState("idle");
    setMessage(nextMessage ?? "");
  };

  const update = (id: string, change: Partial<Video>) => {
    setItems((current) => current.map((video) => video.id === id ? { ...video, ...change } : video));
    markChanged();
  };

  const setAssetBusy = (id: string, busy: boolean) => {
    setBusyAssets((current) => {
      const next = new Set(current);
      if (busy) next.add(id);
      else next.delete(id);
      return next;
    });
  };

  const imported = (video: Video, reused: boolean, version?: string) => {
    if (reused) {
      setMessage(`“${video.title}”已经在视频库中，无需重复写入。`);
      setSaveState("saved");
      if (version) editor.completeSave(editor.beginSave(), version);
      return;
    }
    setItems((current) => current.some((item) => item.id === video.id) ? current : [...current, video]);
    if (version) editor.completeSave(editor.beginSave(), version);
    setSaveState("warning");
    setMessage("视频已写入 content/videos.json，并同步当前编辑列表；如有其他修改仍需保存。");
  };

  const save = async () => {
    if (hasBusyAsset || importing) return;
    const savedRevision = editor.beginSave();
    setSaveState("saving");
    setMessage("正在检查引用并保存视频库……");
    try {
      const normalized = items.map((video) => ({
        ...video,
        description: video.description?.trim() || undefined,
        sourceLabel: video.sourceLabel?.trim() || undefined,
        coverImage: video.coverImage?.trim() || undefined,
      }));
      const response = await fetch("/api/manage/videos", {
        method: "POST",
        headers: { "Content-Type": "application/json", "If-Match": `"${editor.version}"` },
        body: JSON.stringify(normalized),
      });
      const result = await response.json() as { ok?: boolean; videos?: Video[]; error?: string; version?: string };
      if (!response.ok || !result.ok || !result.videos || !result.version) throw new Error(result.error ?? "保存失败。");
      const stillClean = editor.completeSave(savedRevision, result.version);
      if (stillClean) setItems(result.videos);
      setSaveState(stillClean ? "saved" : "warning");
      setMessage(stillClean
        ? "视频资料库已保存到本地文件。粉丝页、行程和首页引用保护均已通过检查。"
        : "文件已保存，但保存期间的新编辑尚未写入，请再次保存。");
    } catch (error) {
      setSaveState("error");
      setMessage(error instanceof Error ? error.message : "保存失败。");
    }
  };

  const remove = (video: Video) => {
    const refs = referencesByVideo.get(video.id) ?? [];
    if (refs.length) {
      setSaveState("warning");
      setMessage(`无法删除“${video.title}”：仍被 ${refs.map((reference) => reference.owner).join("、")} 引用。请先解除关联。`);
      return;
    }
    if (!window.confirm(`从视频库删除“${video.title}”吗？当前没有嘉宾、行程或首页精选引用它。保存后才会写入文件。`)) return;
    setItems((current) => current.filter((item) => item.id !== video.id));
    markChanged("视频已从当前编辑列表移除；尚未保存到文件。");
  };

  return (
    <section className="music-manager">
      <div className="manager-toolbar">
        <div><strong>全局视频资料</strong><span>{editor.dirty ? "有尚未保存的修改" : `${items.length} 条视频，内容已同步`}</span></div>
        <div className="manager-toolbar-actions"><button className="manager-save" type="button" onClick={() => void save()} disabled={saveState === "saving" || hasBusyAsset || importing}>{saveState === "saving" ? "保存中…" : "保存视频库"}</button></div>
      </div>
      {message ? <p className={`manager-message is-${saveState}`} role="status">{message}</p> : null}
      <ContentHistoryPanel file="videos.json" version={editor.version} disabled={saveState === "saving" || hasBusyAsset} onRestored={(version) => { editor.completeSave(editor.beginSave(), version); window.location.reload(); }} />

      <section className="manager-form-section">
        <header><span>01</span><div><h2>解析新视频</h2><p>相同 BVID 只会保留一份；导入后立即可用于关联。</p></div></header>
        <BilibiliImporter expectedVersion={editor.version} onBusyChange={setImporting} onImported={imported} />
      </section>

      <section className="manager-form-section">
        <header><span>02</span><div><h2>视频条目</h2><p>点击标题打开 B站；删除前会显示所有具体引用位置。</p></div></header>
        <div className="manage-search-row">
          <label><span>搜索视频库</span><input value={query} onChange={(event) => { setQuery(event.target.value); setPage(1); }} placeholder="标题、BVID、简介" /></label>
          <small>匹配 {filtered.length} 条 · 第 {currentPage}/{pageCount} 页</small>
        </div>
        <div className="manager-video-editor-list">
          {visible.map((video) => {
            const videoReferences = referencesByVideo.get(video.id) ?? [];
            return (
              <details key={video.id}>
                <summary><a className="manager-video-title-link" href={video.bilibiliUrl} target="_blank" rel="noopener noreferrer" onClick={(event) => event.stopPropagation()}>{video.title} ↗</a><span>{video.date} · 引用 {videoReferences.length} 处</span></summary>
                <div className="manager-form-grid">
                  <div className="manage-permanent-id manager-field-wide"><span>永久 ID</span><code>{video.id}</code></div>
                  <label className="manager-field-wide"><span>视频标题</span><input value={video.title} onChange={(event) => update(video.id, { title: event.target.value })} /></label>
                  <label><span>BVID</span><input value={video.bvid} readOnly /></label>
                  <label><span>发布日期</span><input type="date" value={video.date} onChange={(event) => update(video.id, { date: event.target.value })} /></label>
                  <label className="manager-field-wide"><span>Bilibili 链接</span><input type="url" value={video.bilibiliUrl} readOnly /></label>
                  <label><span>来源名称</span><input value={video.sourceLabel ?? ""} onChange={(event) => update(video.id, { sourceLabel: event.target.value || undefined })} /></label>
                  <label className="manager-field-wide"><span>视频简介</span><textarea rows={3} value={video.description ?? ""} onChange={(event) => update(video.id, { description: event.target.value || undefined })} /></label>
                  <VideoCoverField video={video} disabled={hasBusyAsset || importing} onBusyChange={(busy) => setAssetBusy(video.id, busy)} onChange={(coverImage) => update(video.id, { coverImage })} />
                  <div className="manager-field-wide manage-reference-list">
                    <strong>引用位置</strong>
                    {videoReferences.length ? videoReferences.map((reference, index) => (
                      <span key={`${reference.owner}-${index}`}>{reference.href ? <a href={reference.href} target="_blank" rel="noopener noreferrer">{reference.owner} ↗</a> : reference.owner}</span>
                    )) : <small>当前没有内容引用这条视频。</small>}
                  </div>
                  <button className="manager-remove-video" type="button" disabled={hasBusyAsset || importing} onClick={() => remove(video)}>删除这条视频</button>
                </div>
              </details>
            );
          })}
          {!visible.length ? <p className="manager-no-videos">没有匹配的视频。</p> : null}
        </div>
        <nav className="event-video-pagination" aria-label="视频库分页">
          <span>每页 {PAGE_SIZE} 条</span>
          <div><button type="button" disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)}>上一页</button><button type="button" disabled={currentPage === pageCount} onClick={() => setPage(currentPage + 1)}>下一页</button></div>
        </nav>
      </section>
    </section>
  );
}
