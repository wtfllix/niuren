"use client";

import Image from "next/image";
import { useId, useMemo, useState } from "react";
import { BilibiliImporter } from "@/components/bilibili-importer";
import { ContentHistoryPanel } from "@/components/manage/content-history-panel";
import { useLocalEditor } from "@/components/manage/use-local-editor";
import { VideoAssociation } from "@/components/manage/video-association";
import type { Person, SocialLink, Video } from "@/lib/types";

type PeopleManagerProps = {
  initialPeople: Person[];
  initialVideos: Video[];
  initialVersion: string;
  initialVideoVersion: string;
};

type SaveState = "idle" | "saving" | "saved" | "warning" | "error";

const socialPlatforms = ["Bilibili", "抖音", "小红书", "微博", "虎牙", "斗鱼", "快手", "Instagram", "X", "YouTube"];

type ImageUploadFieldProps = {
  label: string;
  slug: string;
  imageName: string;
  value: string;
  optional?: boolean;
  disabled?: boolean;
  onBusyChange: (busy: boolean) => void;
  onChange: (path: string) => void;
};

function ImageUploadField({ label, slug, imageName, value, optional, disabled, onBusyChange, onChange }: ImageUploadFieldProps) {
  const inputId = useId();
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const canPreview = value.startsWith("/images/");

  const upload = async (file: File | undefined) => {
    if (!file || uploading) return;
    setUploading(true);
    onBusyChange(true);
    setError("");
    try {
      const formData = new FormData();
      formData.set("file", file);
      formData.set("slug", slug);
      formData.set("name", imageName);
      const response = await fetch("/api/manage/images", { method: "POST", body: formData });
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
        {canPreview ? <Image src={value} alt="" fill sizes="150px" unoptimized /> : <span>暂无图片</span>}
      </div>
      <div className="manager-image-controls">
        <strong>{label}</strong>
        <div>
          <label className="manager-upload-button" htmlFor={inputId}>{uploading ? "上传中…" : "选择图片"}</label>
          <input id={inputId} type="file" accept="image/jpeg,image/png,image/webp,image/avif" disabled={uploading || disabled} onChange={(event) => void upload(event.target.files?.[0])} />
          {optional && value ? <button type="button" disabled={disabled} onClick={() => onChange("")}>清除</button> : null}
        </div>
        <input value={value} placeholder="/images/people/..." disabled={disabled} onChange={(event) => onChange(event.target.value)} />
        <small>支持 JPG、PNG、WebP、AVIF，最大 5MB。也可以手动填写路径。</small>
        {error ? <em>{error}</em> : null}
      </div>
    </div>
  );
}

function localDate() {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function splitList(value: string) {
  return value.split(/[,，、]/).map((item) => item.trim()).filter(Boolean);
}

function createPerson(): Person {
  const token = Date.now().toString(36);
  const firstSeen = localDate();
  return {
    id: `person_${token}`,
    slug: `guest-${token}`,
    name: "新嘉宾",
    aliases: [],
    summary: "",
    firstSeen,
    tags: [firstSeen.slice(0, 4)],
    timelinePhoto: "",
    coverImage: undefined,
    socialLinks: [],
    sources: [],
    videoIds: [],
  };
}

function createSocialLink(): SocialLink {
  return { platform: "", handle: "账号名称", url: undefined };
}

function editablePerson(person: Person): Person {
  return structuredClone(person);
}

export function PeopleManager({ initialPeople, initialVideos, initialVersion, initialVideoVersion }: PeopleManagerProps) {
  const editor = useLocalEditor(initialVersion);
  const socialPlatformListId = useId();
  const [people, setPeople] = useState<Person[]>(() => initialPeople.map(editablePerson));
  const [availableVideos, setAvailableVideos] = useState<Video[]>(() => structuredClone(initialVideos));
  const [selectedId, setSelectedId] = useState(initialPeople[0]?.id ?? "");
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [message, setMessage] = useState("");
  const [tagDrafts, setTagDrafts] = useState<Record<string, string>>({});
  const [query, setQuery] = useState("");
  const [videoVersion, setVideoVersion] = useState(initialVideoVersion);
  const [busyAssets, setBusyAssets] = useState<Set<string>>(() => new Set());
  const [importing, setImporting] = useState(false);
  const initialIds = useMemo(() => new Set(initialPeople.map((person) => person.id)), [initialPeople]);
  const selected = people.find((person) => person.id === selectedId) ?? null;
  const sortedPeople = useMemo(() => [...people]
    .filter((person) => {
      const normalized = query.trim().toLowerCase();
      return !normalized || [person.name, person.slug, person.firstSeen, person.tags.join(" "), person.aliases.join(" ")]
        .some((value) => value.toLowerCase().includes(normalized));
    })
    .sort((a, b) => a.firstSeen.localeCompare(b.firstSeen)), [people, query]);
  const availableVideosWithPeople = useMemo(
    () => availableVideos.map((video) => ({
      ...video,
      personName: people.filter((person) => person.videoIds.includes(video.id)).map((person) => person.name).join("、") || "未关联嘉宾",
    })),
    [availableVideos, people],
  );
  const hasBusyAsset = busyAssets.size > 0;

  const markChanged = (nextMessage?: string) => {
    editor.markChanged();
    setSaveState("idle");
    setMessage(nextMessage ?? "");
  };

  const updatePersonById = (id: string, update: Partial<Person>) => {
    setPeople((current) => current.map((person) => person.id === id ? { ...person, ...update } : person));
    markChanged();
  };

  const updateSelected = (update: Partial<Person>) => {
    if (selected) updatePersonById(selected.id, update);
  };

  const setAssetBusy = (key: string, busy: boolean) => {
    setBusyAssets((current) => {
      const next = new Set(current);
      if (busy) next.add(key);
      else next.delete(key);
      return next;
    });
  };

  const updateSocialLink = (linkIndex: number, update: Partial<SocialLink>) => {
    if (!selected) return;
    updateSelected({ socialLinks: selected.socialLinks.map((link, index) => index === linkIndex ? { ...link, ...update } : link) });
  };

  const addPerson = () => {
    const person = createPerson();
    setPeople((current) => [...current, person]);
    setSelectedId(person.id);
    markChanged();
  };

  const appendImportedVideo = (video: Video, _reused: boolean, version?: string) => {
    setAvailableVideos((current) => current.some((item) => item.id === video.id) ? current : [...current, video]);
    if (version) setVideoVersion(version);
    if (selected && !selected.videoIds.includes(video.id)) updateSelected({ videoIds: [...selected.videoIds, video.id], videoOrder: "manual" });
    setMessage("视频已写入资料库；它与当前嘉宾的关联仍需保存人物档案。");
    setSaveState("warning");
  };

  const removePerson = () => {
    if (!selected || !window.confirm(`确定删除“${selected.name}”吗？保存后才会写入文件。`)) return;
    const remaining = people.filter((person) => person.id !== selected.id);
    setPeople(remaining);
    setSelectedId(remaining[0]?.id ?? "");
    markChanged("嘉宾已从本地编辑器移除；尚未保存到文件。");
  };

  const save = async () => {
    if (hasBusyAsset || importing) return;
    const savedRevision = editor.beginSave();
    setSaveState("saving");
    setMessage("正在校验并保存到本地文件……");
    try {
      const normalized = people.map((person) => ({
        ...person,
        coverImage: person.coverImage?.trim() || undefined,
        socialLinks: person.socialLinks.map((link) => ({
          ...link,
          platform: link.platform.trim(),
          handle: link.handle.trim(),
          url: link.url?.trim() || undefined,
        })),
      }));
      const response = await fetch("/api/manage/people", {
        method: "POST",
        headers: { "Content-Type": "application/json", "If-Match": `"${editor.version}"` },
        body: JSON.stringify(normalized),
      });
      const result = await response.json() as { ok?: boolean; people?: Person[]; error?: string; version?: string };
      if (!response.ok || !result.ok || !result.people || !result.version) throw new Error(result.error ?? "保存失败。");
      const stillClean = editor.completeSave(savedRevision, result.version);
      if (stillClean) setPeople(result.people);
      setSaveState(stillClean ? "saved" : "warning");
      setMessage(stillClean
        ? "已保存到 content/people.json。素材已上传不代表线上已部署。"
        : "文件已保存，但你在保存期间继续编辑的内容仍未保存。请再次保存。");
    } catch (error) {
      setSaveState("error");
      setMessage(error instanceof Error ? error.message : "保存失败。");
    }
  };

  return (
    <div className="people-manager">
      <aside className="manager-sidebar">
        <div className="manager-sidebar-heading"><strong>嘉宾档案</strong><span>{people.length} 位</span></div>
        <button className="manager-add-person" type="button" onClick={addPerson}>＋ 新增嘉宾</button>
        <div className="manage-search-row">
          <label><span>搜索</span><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="姓名、短地址、标签" /></label>
        </div>
        <nav aria-label="选择要编辑的嘉宾">
          {sortedPeople.map((person) => (
            <button key={person.id} type="button" className={person.id === selectedId ? "is-active" : ""} onClick={() => setSelectedId(person.id)}>
              <strong>{person.name}</strong><span>{person.firstSeen}</span>
            </button>
          ))}
        </nav>
      </aside>

      <section className="manager-editor">
        {selected ? <>
          <div className="manager-toolbar">
            <div><strong>{selected.name}</strong><span>{editor.dirty ? "有尚未保存的修改" : "内容已同步到本地文件"}</span></div>
            <div className="manager-toolbar-actions">
              <button className="manager-delete" type="button" onClick={removePerson} disabled={hasBusyAsset || importing}>删除嘉宾</button>
              <button className="manager-save" type="button" onClick={() => void save()} disabled={saveState === "saving" || hasBusyAsset || importing}>{saveState === "saving" ? "保存中…" : "保存全部修改"}</button>
            </div>
          </div>
          {message ? <p className={`manager-message is-${saveState}`} role="status">{message}</p> : null}
          <ContentHistoryPanel file="people.json" version={editor.version} disabled={saveState === "saving" || hasBusyAsset} onRestored={(version) => { editor.completeSave(editor.beginSave(), version); window.location.reload(); }} />

          <section className="manager-form-section">
            <header><span>01</span><div><h2>人物信息</h2><p>这些内容会用于嘉宾列表、人物详情、评分和小游戏。</p></div></header>
            <div className="manager-form-grid">
              <div className="manage-permanent-id manager-field-wide"><span>永久 ID</span><code>{selected.id}</code></div>
              <label><span>显示名称</span><input value={selected.name} onChange={(event) => updateSelected({ name: event.target.value })} /></label>
              <label><span>首次出现日期（大概）</span><input type="date" value={selected.firstSeen} onChange={(event) => updateSelected({ firstSeen: event.target.value })} /></label>
              <label><span>页面短地址</span><input value={selected.slug} readOnly={initialIds.has(selected.id)} onChange={(event) => updateSelected({ slug: event.target.value.toLowerCase() })} /><small>{initialIds.has(selected.id) ? "已创建嘉宾的公开短地址保持稳定。" : "只能用小写英文、数字和短横线。"}</small></label>
              <label className="manager-field-wide"><span>人物简介</span><textarea rows={4} value={selected.summary} onChange={(event) => updateSelected({ summary: event.target.value })} /><small>这段内容会用于人物卡片、详情页和 SEO。</small></label>
              <div className="manager-social-editor manager-field-wide">
                <header><div><strong>社交账号</strong><small>主页链接可以留空，账号名称仍会正常显示。</small></div><button type="button" onClick={() => updateSelected({ socialLinks: [...selected.socialLinks, createSocialLink()] })}>＋ 添加账号</button></header>
                {selected.socialLinks.map((link, linkIndex) => (
                  <div className="manager-social-row" key={`social-link-${linkIndex}`}>
                    <label><span>平台</span><input list={socialPlatformListId} value={link.platform} maxLength={30} placeholder="选择或输入平台" onChange={(event) => updateSocialLink(linkIndex, { platform: event.target.value })} /></label>
                    <label><span>账号名称</span><input value={link.handle} onChange={(event) => updateSocialLink(linkIndex, { handle: event.target.value })} /></label>
                    <label><span>主页链接（可选）</span><input type="url" value={link.url ?? ""} onChange={(event) => updateSocialLink(linkIndex, { url: event.target.value || undefined })} /></label>
                    <button type="button" aria-label={`删除 ${link.platform || "这个"}账号`} onClick={() => updateSelected({ socialLinks: selected.socialLinks.filter((_, index) => index !== linkIndex) })}>×</button>
                  </div>
                ))}
                <datalist id={socialPlatformListId}>{socialPlatforms.map((platform) => <option value={platform} key={platform} />)}</datalist>
                {!selected.socialLinks.length ? <p>还没有社交账号。</p> : null}
              </div>
              <label className="manager-field-wide"><span>标签</span><input value={tagDrafts[selected.id] ?? selected.tags.join("、")} onChange={(event) => { const value = event.target.value; setTagDrafts((current) => ({ ...current, [selected.id]: value })); updateSelected({ tags: splitList(value) }); }} /><small>多个标签用逗号或顿号分隔</small></label>
              <ImageUploadField
                label="嘉宾列表照片"
                slug={selected.slug}
                imageName="timeline"
                value={selected.timelinePhoto}
                onBusyChange={(busy) => setAssetBusy(`${selected.id}:timeline`, busy)}
                onChange={(timelinePhoto) => updatePersonById(selected.id, { timelinePhoto })}
              />
              <ImageUploadField
                label="女嘉宾照片（排行榜 / 弹窗）"
                slug={selected.slug}
                imageName="cover"
                value={selected.coverImage ?? ""}
                optional
                onBusyChange={(busy) => setAssetBusy(`${selected.id}:cover`, busy)}
                onChange={(path) => updatePersonById(selected.id, { coverImage: path || undefined })}
              />
            </div>
          </section>

          <section className="manager-form-section">
            <header><span>02</span><div><h2>关联视频</h2><p>支持搜索、查看已选项和调整顺序；导入后即可关联并保存。</p></div></header>
            <BilibiliImporter expectedVersion={videoVersion} onBusyChange={setImporting} onImported={appendImportedVideo} />
            <VideoAssociation videos={availableVideosWithPeople} selectedIds={selected.videoIds} onChange={(videoIds) => updateSelected({ videoIds, videoOrder: "manual" })} />
          </section>
        </> : <div className="manager-empty"><p>当前筛选下没有嘉宾档案。</p><button type="button" onClick={addPerson}>新增嘉宾</button></div>}
      </section>
    </div>
  );
}
