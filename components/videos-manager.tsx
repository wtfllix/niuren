"use client";

import Image from "next/image";
import { useId, useState } from "react";
import { BilibiliImporter } from "@/components/bilibili-importer";
import type { Video } from "@/lib/types";

type SaveState = "idle" | "saving" | "saved" | "error";

function VideoCoverField({ video, onChange }: { video: Video; onChange: (path?: string) => void }) {
  const inputId = useId();
  const [uploading, setUploading] = useState(false);
  const upload = async (file?: File) => {
    if (!file) return;
    setUploading(true);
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
    } finally { setUploading(false); }
  };
  return <div className="manager-image-field manager-field-wide"><div className="manager-image-preview">{video.coverImage ? <Image src={video.coverImage} alt="" fill sizes="150px" unoptimized /> : <span>暂无封面</span>}</div><div className="manager-image-controls"><strong>视频封面</strong><div><label className="manager-upload-button" htmlFor={inputId}>{uploading ? "上传中…" : "选择图片"}</label><input id={inputId} type="file" accept="image/jpeg,image/png,image/webp,image/avif" disabled={uploading} onChange={(event) => void upload(event.target.files?.[0])} />{video.coverImage ? <button type="button" onClick={() => onChange(undefined)}>清除</button> : null}</div><input value={video.coverImage ?? ""} onChange={(event) => onChange(event.target.value || undefined)} /></div></div>;
}

export function VideosManager({ initialVideos }: { initialVideos: Video[] }) {
  const [items, setItems] = useState<Video[]>(() => structuredClone(initialVideos));
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [message, setMessage] = useState("");
  const [dirty, setDirty] = useState(false);
  const update = (index: number, change: Partial<Video>) => { setItems((current) => current.map((video, videoIndex) => videoIndex === index ? { ...video, ...change } : video)); setDirty(true); setSaveState("idle"); };
  const imported = (video: Video) => {
    setItems((current) => current.some((item) => item.id === video.id) ? current : [...current, video]);
    setMessage(`“${video.title}”已经在视频库中。`);
    setSaveState("saved");
  };
  const save = async () => {
    setSaveState("saving"); setMessage("正在校验并保存视频库……");
    try {
      const normalized = items.map((video) => ({ ...video, description: video.description?.trim() || undefined, sourceLabel: video.sourceLabel?.trim() || undefined, coverImage: video.coverImage?.trim() || undefined }));
      const response = await fetch("/api/manage/videos", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(normalized) });
      const result = await response.json() as { ok?: boolean; videos?: Video[]; error?: string };
      if (!response.ok || !result.ok || !result.videos) throw new Error(result.error ?? "保存失败。");
      setItems(result.videos); setDirty(false); setSaveState("saved"); setMessage("视频资料库已保存。");
    } catch (error) { setSaveState("error"); setMessage(error instanceof Error ? error.message : "保存失败。"); }
  };
  return <section className="music-manager"><div className="manager-toolbar"><div><strong>全局视频资料</strong><span>{dirty ? "有尚未保存的修改" : `${items.length} 条视频`}</span></div><div className="manager-toolbar-actions"><button className="manager-save" type="button" onClick={() => void save()} disabled={saveState === "saving"}>{saveState === "saving" ? "保存中…" : "保存视频库"}</button></div></div>{message ? <p className={`manager-message is-${saveState}`} role="status">{message}</p> : null}<section className="manager-form-section"><header><span>01</span><div><h2>解析新视频</h2><p>相同 BVID 只会保留一份。</p></div></header><BilibiliImporter onImported={imported} /></section><section className="manager-form-section"><header><span>02</span><div><h2>视频条目</h2><p>点击标题直接打开视频；点击条目其他位置展开编辑。</p></div></header><div className="manager-video-editor-list">{items.map((video, index) => <details key={video.id}><summary><a className="manager-video-title-link" href={video.bilibiliUrl} target="_blank" rel="noopener noreferrer" onClick={(event) => event.stopPropagation()}>{video.title} ↗</a><span>{video.date}</span></summary><div className="manager-form-grid"><label className="manager-field-wide"><span>视频标题</span><input value={video.title} onChange={(event) => update(index, { title: event.target.value })} /></label><label><span>BVID</span><input value={video.bvid} onChange={(event) => update(index, { bvid: event.target.value })} /></label><label><span>发布日期</span><input type="date" value={video.date} onChange={(event) => update(index, { date: event.target.value })} /></label><label className="manager-field-wide"><span>Bilibili 链接</span><input type="url" value={video.bilibiliUrl} onChange={(event) => update(index, { bilibiliUrl: event.target.value })} /></label><label><span>来源名称</span><input value={video.sourceLabel ?? ""} onChange={(event) => update(index, { sourceLabel: event.target.value || undefined })} /></label><label className="manager-field-wide"><span>视频简介</span><textarea rows={3} value={video.description ?? ""} onChange={(event) => update(index, { description: event.target.value || undefined })} /></label><VideoCoverField video={video} onChange={(coverImage) => update(index, { coverImage })} /><button className="manager-remove-video" type="button" onClick={() => { if (window.confirm(`从资料库删除“${video.title}”吗？保存时会检查引用。`)) { setItems((current) => current.filter((item) => item.id !== video.id)); setDirty(true); } }}>删除这条视频</button></div></details>)}</div></section></section>;
}
