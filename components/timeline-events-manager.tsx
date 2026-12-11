"use client";

import Image from "next/image";
import { useId, useMemo, useState } from "react";
import { BilibiliImporter } from "@/components/bilibili-importer";
import { AssetInfo } from "@/components/manage/asset-info";
import { ContentHistoryPanel } from "@/components/manage/content-history-panel";
import { FocusPicker } from "@/components/manage/focus-picker";
import { useLocalEditor } from "@/components/manage/use-local-editor";
import { VideoAssociation } from "@/components/manage/video-association";
import type { Source, TimelineEvent, Video } from "@/lib/types";

type AvailableVideo = Video & { personName: string };
type SaveState = "idle" | "saving" | "saved" | "warning" | "error";
type Impact = {
  comments: number | null;
  ratings: number | null;
  honors: number | null;
  databaseAvailable: boolean;
  message?: string;
};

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
    journeyFocus: { desktop: "50% 50%", mobile: "50% 50%", thumbnail: "50% 50%" },
    archived: false,
  };
}

function EventImageField({
  eventId,
  eventTitle,
  label,
  value,
  imageName,
  optional,
  disabled,
  onBusyChange,
  onChange,
}: {
  eventId: string;
  eventTitle: string;
  label: string;
  value: string;
  imageName: string;
  optional?: boolean;
  disabled?: boolean;
  onBusyChange: (busy: boolean) => void;
  onChange: (path: string) => void;
}) {
  const inputId = useId();
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const slug = eventId.replace(/^event_/, "event-").replaceAll("_", "-");

  const upload = async (file: File | undefined) => {
    if (!file || uploading) return;
    setUploading(true);
    onBusyChange(true);
    setError("");
    try {
      const data = new FormData();
      data.set("file", file);
      data.set("slug", slug);
      data.set("name", imageName);
      data.set("collection", "events");
      const response = await fetch("/api/manage/images", { method: "POST", body: data });
      const result = await response.json() as { ok?: boolean; path?: string; error?: string };
      if (!response.ok || !result.ok || !result.path) throw new Error(result.error ?? "上传失败。");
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
      <div className="manager-image-preview">
        {value.startsWith("/images/") ? <Image src={value} alt="" fill sizes="150px" unoptimized /> : <span>暂无图片</span>}
      </div>
      <div className="manager-image-controls">
        <strong>{label}</strong>
        <div>
          <label className="manager-upload-button" htmlFor={inputId}>{uploading ? "上传中…" : "选择图片"}</label>
          <input
            id={inputId}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/avif"
            disabled={uploading || disabled}
            onChange={(event) => void upload(event.target.files?.[0])}
          />
          {optional && value ? <button type="button" disabled={disabled} onClick={() => onChange("")}>移除引用</button> : null}
        </div>
        <input value={value} placeholder="/images/events/..." disabled={disabled} onChange={(event) => onChange(event.target.value)} />
        <AssetInfo path={value} />
        {error ? <em>{error}</em> : <small>{eventTitle} · 支持 JPG、PNG、WebP、AVIF，最大 5MB。</small>}
      </div>
    </div>
  );
}

export function TimelineEventsManager({
  initialEvents,
  availableVideos: initialVideos,
  initialVersion,
  initialVideoVersion,
}: {
  initialEvents: TimelineEvent[];
  availableVideos: AvailableVideo[];
  initialVersion: string;
  initialVideoVersion: string;
}) {
  const editor = useLocalEditor(initialVersion);
  const [events, setEvents] = useState<TimelineEvent[]>(() => structuredClone(initialEvents));
  const [participantDrafts, setParticipantDrafts] = useState<Record<string, string>>({});
  const [tagDrafts, setTagDrafts] = useState<Record<string, string>>({});
  const [selectedId, setSelectedId] = useState(initialEvents.find((event) => !event.archived)?.id ?? initialEvents[0]?.id ?? "");
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [message, setMessage] = useState("");
  const [availableVideos, setAvailableVideos] = useState<AvailableVideo[]>(() => structuredClone(initialVideos));
  const [videoVersion, setVideoVersion] = useState(initialVideoVersion);
  const [query, setQuery] = useState("");
  const [archiveFilter, setArchiveFilter] = useState<"active" | "archived" | "all">("active");
  const [busyAssets, setBusyAssets] = useState<Set<string>>(() => new Set());
  const [importing, setImporting] = useState(false);
  const selected = events.find((event) => event.id === selectedId) ?? null;
  const selectedVideoIds = selected?.videoIds ?? [];
  const sortedEvents = useMemo(() => [...events]
    .filter((event) => archiveFilter === "all" || (archiveFilter === "archived" ? event.archived : !event.archived))
    .filter((event) => {
      const normalized = query.trim().toLowerCase();
      return !normalized || [event.title, event.location ?? "", event.date, event.participants.join(" "), event.tags.join(" ")]
        .some((value) => value.toLowerCase().includes(normalized));
    })
    .sort((a, b) => a.date.localeCompare(b.date)), [archiveFilter, events, query]);
  const hasBusyAsset = busyAssets.size > 0;

  const markChanged = (nextMessage?: string) => {
    editor.markChanged();
    setSaveState("idle");
    setMessage(nextMessage ?? "");
  };

  const updateEventById = (id: string, update: Partial<TimelineEvent>) => {
    setEvents((current) => current.map((event) => event.id === id ? { ...event, ...update } : event));
    markChanged();
  };

  const updateSelected = (update: Partial<TimelineEvent>) => {
    if (selected) updateEventById(selected.id, update);
  };

  const setAssetBusy = (key: string, busy: boolean) => {
    setBusyAssets((current) => {
      const next = new Set(current);
      if (busy) next.add(key);
      else next.delete(key);
      return next;
    });
  };

  const addEvent = () => {
    const event = createEvent();
    setEvents((current) => [...current, event]);
    setSelectedId(event.id);
    setArchiveFilter("active");
    markChanged();
  };

  const archiveSelected = () => {
    if (!selected) return;
    updateSelected({ archived: !selected.archived });
    setMessage(selected.archived ? "已取消归档，保存后会重新进入 Journey。" : "已标记归档，保存后会从前台行程列表隐藏，永久 ID 和线上互动数据仍会保留。");
  };

  const fetchImpact = async (id: string) => {
    const response = await fetch(`/api/manage/timeline-events/impact?id=${encodeURIComponent(id)}`);
    const result = await response.json() as Impact & { ok?: boolean; error?: string };
    if (!response.ok || !result.ok) throw new Error(result.error ?? "无法读取行程影响。");
    return result;
  };

  const removeEvent = async () => {
    if (!selected) return;
    setSaveState("warning");
    setMessage("正在检查留言、评分和荣誉影响……");
    try {
      const impact = await fetchImpact(selected.id);
      const detail = impact.databaseAvailable
        ? `留言 ${impact.comments ?? 0} 条，评分 ${impact.ratings ?? 0} 条，已解锁荣誉 ${impact.honors ?? 0} 个`
        : impact.message;
      const recommendation = (impact.comments ?? 0) + (impact.ratings ?? 0) + (impact.honors ?? 0) > 0
        ? "推荐使用“归档行程”保留互动数据。"
        : "删除后保存才会写入文件。";
      if (!window.confirm(`删除“${selected.title}”的影响：${detail}。\n\n${recommendation}\n\n确定继续删除吗？`)) {
        setSaveState("idle");
        setMessage("");
        return;
      }
      const remaining = events.filter((event) => event.id !== selected.id);
      setEvents(remaining);
      setSelectedId(remaining[0]?.id ?? "");
      markChanged("行程已从本地编辑器移除；尚未保存到文件。");
    } catch (error) {
      setSaveState("error");
      setMessage(error instanceof Error ? error.message : "无法读取行程影响。");
    }
  };

  const appendImportedVideo = (video: Video, _reused: boolean, version?: string) => {
    setAvailableVideos((current) => current.some((entry) => entry.id === video.id) ? current : [...current, { ...video, personName: "未关联嘉宾" }]);
    if (version) setVideoVersion(version);
    if (selected && !selected.videoIds.includes(video.id)) updateSelected({ videoIds: [...selected.videoIds, video.id], videoOrder: "manual" });
    setMessage("视频已写入资料库；它与当前行程的关联仍需点击“保存全部修改”。");
    setSaveState("warning");
  };

  const updateSource = (index: number, update: Partial<Source>) => {
    if (!selected) return;
    updateSelected({ sources: selected.sources.map((source, sourceIndex) => sourceIndex === index ? { ...source, ...update } : source) });
  };

  const save = async () => {
    if (hasBusyAsset || importing) return;
    const savedRevision = editor.beginSave();
    setSaveState("saving");
    setMessage("正在校验并保存到本地文件……");
    try {
      const normalized = events.map((event) => ({
        ...event,
        archived: event.archived ? true : undefined,
        endDate: event.endDate?.trim() || undefined,
        location: event.location?.trim() || undefined,
        journeyArtwork: event.journeyArtwork?.trim() || undefined,
        journeyThumbnail: event.journeyThumbnail?.trim() || undefined,
        sources: event.sources.map((source) => ({ label: source.label.trim(), url: source.url?.trim() || undefined })),
      }));
      const response = await fetch("/api/manage/timeline-events", {
        method: "POST",
        headers: { "Content-Type": "application/json", "If-Match": `"${editor.version}"` },
        body: JSON.stringify(normalized),
      });
      const result = await response.json() as { ok?: boolean; events?: TimelineEvent[]; error?: string; version?: string };
      if (!response.ok || !result.ok || !result.events || !result.version) throw new Error(result.error ?? "保存失败。");
      const stillClean = editor.completeSave(savedRevision, result.version);
      if (stillClean) setEvents(result.events);
      setSaveState(stillClean ? "saved" : "warning");
      setMessage(stillClean
        ? "已保存到 content/timeline-events.json。素材已上传不代表线上已部署，需按发布流程部署后才会更新线上。"
        : "文件已保存，但你在保存期间继续编辑的内容仍未保存。请再次保存。");
    } catch (error) {
      const conflict = responseStatusMessage(error);
      setSaveState("error");
      setMessage(conflict);
    }
  };

  const focus = selected?.journeyFocus ?? { desktop: "50% 50%", mobile: "50% 50%", thumbnail: "50% 50%" };
  const mainJourneyImage = selected?.journeyArtwork || selected?.timelinePhoto || "";
  const thumbnailImage = selected?.journeyThumbnail || selected?.journeyArtwork || selected?.timelinePhoto || "";

  return (
    <div className="people-manager">
      <aside className="manager-sidebar">
        <div className="manager-sidebar-heading"><strong>行程节点</strong><span>{events.length} 个</span></div>
        <button className="manager-add-person" type="button" onClick={addEvent}>＋ 新增行程</button>
        <div className="manage-search-row">
          <label><span>搜索</span><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="标题、地点、日期、标签" /></label>
        </div>
        <div className="manage-search-row">
          <label><span>状态</span><select value={archiveFilter} onChange={(event) => setArchiveFilter(event.target.value as typeof archiveFilter)}><option value="active">当前行程</option><option value="archived">已归档</option><option value="all">全部</option></select></label>
          <small>{sortedEvents.length} 条</small>
        </div>
        <nav aria-label="选择要编辑的行程">
          {sortedEvents.map((event) => (
            <button key={event.id} type="button" className={event.id === selectedId ? "is-active" : ""} onClick={() => setSelectedId(event.id)}>
              <strong>{event.title}{event.archived ? " · 归档" : ""}</strong><span>{event.date}</span>
            </button>
          ))}
        </nav>
      </aside>
      <section className="manager-editor">
        {selected ? <>
          <div className="manager-toolbar">
            <div><strong>{selected.title}</strong><span>{editor.dirty ? "有尚未保存的修改" : "内容已同步到本地文件"}</span></div>
            <div className="manager-toolbar-actions">
              <button className="manager-delete" type="button" onClick={() => void removeEvent()} disabled={hasBusyAsset || importing}>删除行程</button>
              <button type="button" onClick={archiveSelected} disabled={hasBusyAsset || importing}>{selected.archived ? "取消归档" : "归档行程"}</button>
              <button className="manager-save" type="button" onClick={() => void save()} disabled={saveState === "saving" || hasBusyAsset || importing}>{saveState === "saving" ? "保存中…" : "保存全部修改"}</button>
            </div>
          </div>
          {message ? <p className={`manager-message is-${saveState}`} role="status">{message}</p> : null}
          <ContentHistoryPanel file="timeline-events.json" version={editor.version} disabled={saveState === "saving" || hasBusyAsset} onRestored={(version) => { editor.completeSave(editor.beginSave(), version); window.location.reload(); }} />

          <section className="manager-form-section">
            <header><span>01</span><div><h2>行程信息</h2><p>原始现场照片与 Journey 插画分开维护；发布后永久 ID 不可修改。</p></div></header>
            <div className="manager-form-grid">
              <div className="manage-permanent-id manager-field-wide"><span>永久 ID</span><code>{selected.id}</code></div>
              <label className="manager-field-wide"><span>事件标题</span><input value={selected.title} maxLength={80} onChange={(event) => updateSelected({ title: event.target.value })} /></label>
              <label><span>开始日期</span><input type="date" value={selected.date} onChange={(event) => updateSelected({ date: event.target.value })} /></label>
              <label><span>结束日期（可选）</span><input type="date" value={selected.endDate ?? ""} onChange={(event) => updateSelected({ endDate: event.target.value || undefined })} /></label>
              <label className="manager-field-wide"><span>地点（可选）</span><input value={selected.location ?? ""} maxLength={80} onChange={(event) => updateSelected({ location: event.target.value || undefined })} /></label>
              <label className="manager-field-wide"><span>同行 / 出场人物</span><input value={participantDrafts[selected.id] ?? selected.participants.join("、")} onChange={(event) => { const value = event.target.value; setParticipantDrafts((current) => ({ ...current, [selected.id]: value })); updateSelected({ participants: splitList(value) }); }} /><small>自由填写，不要求与嘉宾档案关联；多个名字用顿号或逗号分隔。</small></label>
              <label className="manager-field-wide"><span>行程简介</span><textarea rows={5} value={selected.summary} onChange={(event) => updateSelected({ summary: event.target.value })} /></label>
              <label className="manager-field-wide"><span>标签</span><input value={tagDrafts[selected.id] ?? selected.tags.join("、")} onChange={(event) => { const value = event.target.value; setTagDrafts((current) => ({ ...current, [selected.id]: value })); updateSelected({ tags: splitList(value) }); }} /></label>
              <EventImageField
                eventId={selected.id}
                eventTitle={selected.title}
                label="原始事件照片"
                imageName="timeline"
                value={selected.timelinePhoto}
                onBusyChange={(busy) => setAssetBusy(`${selected.id}:timeline`, busy)}
                onChange={(timelinePhoto) => updateEventById(selected.id, { timelinePhoto })}
              />
            </div>
          </section>

          <section className="manager-form-section">
            <header><span>02</span><div><h2>Journey 专属插画</h2><p>没有插画时沿用原始事件照片，不会自动把原图当成已完成的专属插画。</p></div></header>
            <div className="manager-form-grid">
              <EventImageField
                eventId={selected.id}
                eventTitle={selected.title}
                label="Journey 主画面插画"
                imageName="journey-artwork"
                value={selected.journeyArtwork ?? ""}
                optional
                onBusyChange={(busy) => setAssetBusy(`${selected.id}:journey-artwork`, busy)}
                onChange={(journeyArtwork) => updateEventById(selected.id, { journeyArtwork: journeyArtwork || undefined })}
              />
              <EventImageField
                eventId={selected.id}
                eventTitle={selected.title}
                label="独立缩略图（可选）"
                imageName="journey-thumbnail"
                value={selected.journeyThumbnail ?? ""}
                optional
                onBusyChange={(busy) => setAssetBusy(`${selected.id}:journey-thumbnail`, busy)}
                onChange={(journeyThumbnail) => updateEventById(selected.id, { journeyThumbnail: journeyThumbnail || undefined })}
              />
            </div>
            <div className="manage-focus-grid">
              <FocusPicker label="主画面 · 桌面 4:3" src={mainJourneyImage} value={focus.desktop} aspect="desktop" onChange={(desktop) => updateSelected({ journeyFocus: { ...focus, desktop } })} />
              <FocusPicker label="主画面 · 手机 4:5" src={mainJourneyImage} value={focus.mobile} aspect="mobile" onChange={(mobile) => updateSelected({ journeyFocus: { ...focus, mobile } })} />
              <FocusPicker label="缩略图 · 4:3" src={thumbnailImage} value={focus.thumbnail} aspect="thumbnail" onChange={(thumbnail) => updateSelected({ journeyFocus: { ...focus, thumbnail } })} />
            </div>
          </section>

          <section className="manager-form-section">
            <header><span>03</span><div><h2>相关视频</h2><p>搜索、查看已选顺序；导入视频后无需刷新即可关联并保存。</p></div></header>
            <BilibiliImporter
              expectedVersion={videoVersion}
              onBusyChange={setImporting}
              onImported={appendImportedVideo}
            />
            <VideoAssociation videos={availableVideos} selectedIds={selectedVideoIds} onChange={(videoIds) => updateSelected({ videoIds, videoOrder: "manual" })} />
          </section>

          <section className="manager-form-section">
            <header><span>04</span><div><h2>资料来源</h2><p>可填写普通文字来源，也可附外部链接。</p></div><button type="button" onClick={() => updateSelected({ sources: [...selected.sources, { label: "新来源" }] })}>＋ 添加来源</button></header>
            <div className="event-source-editor">{selected.sources.map((source, index) => <div key={index}><input value={source.label} placeholder="来源名称" onChange={(event) => updateSource(index, { label: event.target.value })} /><input type="url" value={source.url ?? ""} placeholder="https://（可选）" onChange={(event) => updateSource(index, { url: event.target.value || undefined })} /><button type="button" aria-label="删除来源" onClick={() => updateSelected({ sources: selected.sources.filter((_, sourceIndex) => sourceIndex !== index) })}>×</button></div>)}</div>
          </section>
        </> : <div className="manager-empty"><p>当前筛选下没有行程节点。</p><button type="button" onClick={addEvent}>新增行程</button></div>}
      </section>
    </div>
  );
}

function responseStatusMessage(error: unknown) {
  return error instanceof Error ? error.message : "保存失败。";
}
