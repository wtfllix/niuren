"use client";

import Image from "next/image";
import { useId, useMemo, useState } from "react";
import { BilibiliImporter } from "@/components/bilibili-importer";
import type { Source, TimelineEvent, Video } from "@/lib/types";

type AvailableVideo = Video & { personName: string };
type SaveState = "idle" | "saving" | "saved" | "error";
const VIDEOS_PER_PAGE = 10;

function localDate() {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function splitList(value: string) {
  return value.split(/[,，、]/).map((item) => item.trim()).filter(Boolean);
}

function createEvent(): TimelineEvent {
  const token = Date.now().toString(36);
  return {
    id: `event_${token}`,
    title: "新行程",
    date: localDate(),
    participants: [],
    summary: "待补充这次行程的记录。",
    tags: [],
    timelinePhoto: "",
    videoIds: [],
    sources: [],
  };
}

function EventImageField({ event, onChange }: { event: TimelineEvent; onChange: (path: string) => void }) {
  const inputId = useId();
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const slug = event.id.replace(/^event_/, "event-").replaceAll("_", "-");
  const upload = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    setError("");
    try {
      const data = new FormData();
      data.set("file", file);
      data.set("slug", slug);
      data.set("name", "timeline");
      data.set("collection", "events");
      const response = await fetch("/api/manage/images", { method: "POST", body: data });
      const result = await response.json() as { ok?: boolean; path?: string; error?: string };
      if (!response.ok || !result.ok || !result.path) throw new Error(result.error ?? "上传失败。");
      onChange(result.path);
    } catch (uploadError) {
      setError(uploadError instanceof Error ? uploadError.message : "上传失败。");
    } finally {
      setUploading(false);
    }
  };
  return (
    <div className="manager-image-field manager-field-wide">
      <div className="manager-image-preview">{event.timelinePhoto.startsWith("/images/") ? <Image src={event.timelinePhoto} alt="" fill sizes="150px" unoptimized /> : <span>暂无图片</span>}</div>
      <div className="manager-image-controls">
        <strong>时间轴事件合照</strong>
        <div><label className="manager-upload-button" htmlFor={inputId}>{uploading ? "上传中…" : "选择图片"}</label><input id={inputId} type="file" accept="image/jpeg,image/png,image/webp,image/avif" disabled={uploading} onChange={(inputEvent) => void upload(inputEvent.target.files?.[0])} /></div>
        <input value={event.timelinePhoto} placeholder="/images/events/..." onChange={(inputEvent) => onChange(inputEvent.target.value)} />
        {error ? <em>{error}</em> : <small>支持 JPG、PNG、WebP、AVIF，最大 5MB。</small>}
      </div>
    </div>
  );
}

export function TimelineEventsManager({ initialEvents, availableVideos: initialVideos }: { initialEvents: TimelineEvent[]; availableVideos: AvailableVideo[] }) {
  const [events, setEvents] = useState<TimelineEvent[]>(() => structuredClone(initialEvents).map(({ id, title, date, endDate, location, participants, summary, tags, timelinePhoto, videoIds, sources }) => ({ id, title, date, endDate, location, participants, summary, tags, timelinePhoto, videoIds, sources })));
  const [participantDrafts, setParticipantDrafts] = useState<Record<string, string>>({});
  const [tagDrafts, setTagDrafts] = useState<Record<string, string>>({});
  const [selectedId, setSelectedId] = useState(initialEvents[0]?.id ?? "");
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [message, setMessage] = useState("");
  const [dirty, setDirty] = useState(false);
  const [availableVideos, setAvailableVideos] = useState<AvailableVideo[]>(() => structuredClone(initialVideos));
  const [videoPage, setVideoPage] = useState(1);
  const selectedIndex = events.findIndex((event) => event.id === selectedId);
  const selected = selectedIndex >= 0 ? events[selectedIndex] : null;
  const sortedEvents = useMemo(() => [...events].sort((a, b) => a.date.localeCompare(b.date)), [events]);
  const selectedVideoIds = new Set(selected?.videoIds ?? []);
  const orderedVideos = [
    ...availableVideos.filter((video) => selectedVideoIds.has(video.id)),
    ...availableVideos.filter((video) => !selectedVideoIds.has(video.id)),
  ];
  const videoPageCount = Math.max(1, Math.ceil(orderedVideos.length / VIDEOS_PER_PAGE));
  const currentVideoPage = Math.min(videoPage, videoPageCount);
  const visibleVideos = orderedVideos.slice((currentVideoPage - 1) * VIDEOS_PER_PAGE, currentVideoPage * VIDEOS_PER_PAGE);

  const markChanged = () => { setDirty(true); setSaveState("idle"); setMessage(""); };
  const updateEvent = (update: Partial<TimelineEvent>) => {
    if (selectedIndex < 0) return;
    setEvents((current) => current.map((event, index) => index === selectedIndex ? { ...event, ...update } : event));
    markChanged();
  };
  const addEvent = () => {
    const event = createEvent();
    setEvents((current) => [...current, event]);
    setSelectedId(event.id);
    setVideoPage(1);
    markChanged();
  };
  const removeEvent = () => {
    if (!selected || !window.confirm(`确定删除“${selected.title}”吗？保存后才会写入文件。`)) return;
    const remaining = events.filter((event) => event.id !== selected.id);
    setEvents(remaining);
    setSelectedId(remaining[Math.min(selectedIndex, remaining.length - 1)]?.id ?? "");
    setVideoPage(1);
    markChanged();
  };
  const toggleVideo = (videoId: string) => {
    if (!selected) return;
    updateEvent({ videoIds: selected.videoIds.includes(videoId) ? selected.videoIds.filter((id) => id !== videoId) : [...selected.videoIds, videoId] });
    setVideoPage(1);
  };
  const appendImportedVideo = (video: Video) => {
    setAvailableVideos((current) => current.some((item) => item.id === video.id) ? current : [...current, { ...video, personName: "未关联嘉宾" }]);
    if (!selected?.videoIds.includes(video.id)) updateEvent({ videoIds: [...(selected?.videoIds ?? []), video.id] });
    setVideoPage(1);
  };
  const updateSource = (index: number, update: Partial<Source>) => {
    if (!selected) return;
    updateEvent({ sources: selected.sources.map((source, sourceIndex) => sourceIndex === index ? { ...source, ...update } : source) });
  };
  const save = async () => {
    setSaveState("saving");
    setMessage("正在校验并保存……");
    try {
      const normalized = events.map((event) => ({
        ...event,
        endDate: event.endDate?.trim() || undefined,
        location: event.location?.trim() || undefined,
        sources: event.sources.map((source) => ({ label: source.label.trim(), url: source.url?.trim() || undefined })),
      }));
      const response = await fetch("/api/manage/timeline-events", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(normalized) });
      const result = await response.json() as { ok?: boolean; events?: TimelineEvent[]; error?: string };
      if (!response.ok || !result.ok || !result.events) throw new Error(result.error ?? "保存失败。");
      setEvents(result.events);
      setDirty(false);
      setSaveState("saved");
      setMessage("已保存到 content/timeline-events.json");
    } catch (error) {
      setSaveState("error");
      setMessage(error instanceof Error ? error.message : "保存失败。");
    }
  };

  return (
    <div className="people-manager">
      <aside className="manager-sidebar">
        <div className="manager-sidebar-heading"><strong>行程节点</strong><span>{events.length} 个</span></div>
        <button className="manager-add-person" type="button" onClick={addEvent}>＋ 新增行程</button>
        <nav aria-label="选择要编辑的行程">{sortedEvents.map((event) => <button key={event.id} type="button" className={event.id === selectedId ? "is-active" : ""} onClick={() => { setSelectedId(event.id); setVideoPage(1); }}><strong>{event.title}</strong><span>{event.date}</span></button>)}</nav>
      </aside>
      <section className="manager-editor">
        {selected ? <>
          <div className="manager-toolbar"><div><strong>{selected.title}</strong><span>{dirty ? "有尚未保存的修改" : "内容已同步"}</span></div><div className="manager-toolbar-actions"><button className="manager-delete" type="button" onClick={removeEvent}>删除行程</button><button className="manager-save" type="button" onClick={() => void save()} disabled={saveState === "saving"}>{saveState === "saving" ? "保存中…" : "保存全部修改"}</button></div></div>
          {message ? <p className={`manager-message is-${saveState}`} role="status">{message}</p> : null}
          <section className="manager-form-section">
            <header><span>01</span><div><h2>行程信息</h2><p>这些内容会出现在时间轴节点和事件弹窗中。</p></div></header>
            <div className="manager-form-grid">
              <label className="manager-field-wide"><span>事件标题</span><input value={selected.title} maxLength={80} onChange={(inputEvent) => updateEvent({ title: inputEvent.target.value })} /></label>
              <label><span>开始日期</span><input type="date" value={selected.date} onChange={(inputEvent) => updateEvent({ date: inputEvent.target.value })} /></label>
              <label><span>结束日期（可选）</span><input type="date" value={selected.endDate ?? ""} onChange={(inputEvent) => updateEvent({ endDate: inputEvent.target.value || undefined })} /></label>
              <label className="manager-field-wide"><span>地点（可选）</span><input value={selected.location ?? ""} maxLength={80} onChange={(inputEvent) => updateEvent({ location: inputEvent.target.value || undefined })} /></label>
              <label className="manager-field-wide"><span>同行 / 出场人物</span><input value={participantDrafts[selected.id] ?? selected.participants.join("、")} onChange={(inputEvent) => { const value = inputEvent.target.value; setParticipantDrafts((current) => ({ ...current, [selected.id]: value })); updateEvent({ participants: splitList(value) }); }} /><small>自由填写，不要求与嘉宾档案关联；多个名字用顿号或逗号分隔。</small></label>
              <label className="manager-field-wide"><span>行程简介</span><textarea rows={5} value={selected.summary} onChange={(inputEvent) => updateEvent({ summary: inputEvent.target.value })} /></label>
              <label className="manager-field-wide"><span>标签</span><input value={tagDrafts[selected.id] ?? selected.tags.join("、")} onChange={(inputEvent) => { const value = inputEvent.target.value; setTagDrafts((current) => ({ ...current, [selected.id]: value })); updateEvent({ tags: splitList(value) }); }} /></label>
              <EventImageField event={selected} onChange={(timelinePhoto) => updateEvent({ timelinePhoto })} />
            </div>
          </section>
          <section className="manager-form-section">
            <header><span>02</span><div><h2>相关视频</h2><p>从已有视频中自由选择；行程也可以不关联视频。</p></div></header>
            <BilibiliImporter key={selected.id} onImported={appendImportedVideo} />
            <div className="event-video-picker">{visibleVideos.map((video) => <div key={video.id} className={selectedVideoIds.has(video.id) ? "is-selected" : ""}><label><input type="checkbox" checked={selectedVideoIds.has(video.id)} onChange={() => toggleVideo(video.id)} /><span><a className="manager-video-title-link" href={video.bilibiliUrl} target="_blank" rel="noopener noreferrer">{video.title} ↗</a><small>{video.personName} · {video.date}</small></span></label></div>)}</div>
            <nav className="event-video-pagination" aria-label="相关视频分页">
              <span>已选 {selectedVideoIds.size} 条 · 共 {orderedVideos.length} 条 · 第 {currentVideoPage} / {videoPageCount} 页</span>
              <div><button type="button" disabled={currentVideoPage === 1} onClick={() => setVideoPage(currentVideoPage - 1)}>上一页</button><button type="button" disabled={currentVideoPage === videoPageCount} onClick={() => setVideoPage(currentVideoPage + 1)}>下一页</button></div>
            </nav>
          </section>
          <section className="manager-form-section">
            <header><span>03</span><div><h2>资料来源</h2><p>可填写普通文字来源，也可附外部链接。</p></div><button type="button" onClick={() => updateEvent({ sources: [...selected.sources, { label: "新来源" }] })}>＋ 添加来源</button></header>
            <div className="event-source-editor">{selected.sources.map((source, index) => <div key={index}><input value={source.label} placeholder="来源名称" onChange={(inputEvent) => updateSource(index, { label: inputEvent.target.value })} /><input type="url" value={source.url ?? ""} placeholder="https://（可选）" onChange={(inputEvent) => updateSource(index, { url: inputEvent.target.value || undefined })} /><button type="button" aria-label="删除来源" onClick={() => updateEvent({ sources: selected.sources.filter((_, sourceIndex) => sourceIndex !== index) })}>×</button></div>)}</div>
          </section>
        </> : <div className="manager-empty"><p>目前没有行程节点。</p><button type="button" onClick={addEvent}>新增第一个行程</button></div>}
      </section>
    </div>
  );
}
