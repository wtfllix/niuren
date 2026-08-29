"use client";

import Image from "next/image";
import { useId, useMemo, useState } from "react";
import { BilibiliImporter } from "@/components/bilibili-importer";
import type { Person, ResolvedPerson, SocialLink, Video } from "@/lib/types";

type PeopleManagerProps = {
  initialPeople: ResolvedPerson[];
  initialVideos: Video[];
};

type SaveState = "idle" | "saving" | "saved" | "error";

const socialPlatforms = ["Bilibili", "抖音", "小红书", "微博", "虎牙", "斗鱼", "快手", "Instagram", "X", "YouTube"];

type ImageUploadFieldProps = {
  label: string;
  slug: string;
  imageName: string;
  value: string;
  optional?: boolean;
  onChange: (path: string) => void;
};

function ImageUploadField({ label, slug, imageName, value, optional, onChange }: ImageUploadFieldProps) {
  const inputId = useId();
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const canPreview = value.startsWith("/images/");

  const upload = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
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
          <input
            id={inputId}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/avif"
            disabled={uploading}
            onChange={(event) => void upload(event.target.files?.[0])}
          />
          {optional && value ? <button type="button" onClick={() => onChange("")}>清除</button> : null}
        </div>
        <input value={value} placeholder="/images/people/..." onChange={(event) => onChange(event.target.value)} />
        <small>支持 JPG、PNG、WebP、AVIF，最大 5MB。也可以手动填写路径。</small>
        {error ? <em>{error}</em> : null}
      </div>
    </div>
  );
}

function localDate() {
  const date = new Date();
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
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

function editablePerson(person: ResolvedPerson): Person {
  const record = structuredClone(person) as Partial<ResolvedPerson>;
  delete record.videos;
  return record as Person;
}

export function PeopleManager({ initialPeople, initialVideos }: PeopleManagerProps) {
  const socialPlatformListId = useId();
  const [people, setPeople] = useState<Person[]>(() => initialPeople.map(editablePerson));
  const [availableVideos, setAvailableVideos] = useState<Video[]>(() => structuredClone(initialVideos));
  const [selectedId, setSelectedId] = useState(initialPeople[0]?.id ?? "");
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [message, setMessage] = useState("");
  const [dirty, setDirty] = useState(false);
  const [tagDrafts, setTagDrafts] = useState<Record<string, string>>({});

  const selectedIndex = people.findIndex((person) => person.id === selectedId);
  const selected = selectedIndex >= 0 ? people[selectedIndex] : null;
  const sortedPeople = useMemo(
    () => [...people].sort((a, b) => a.firstSeen.localeCompare(b.firstSeen)),
    [people],
  );

  const markChanged = () => {
    setDirty(true);
    setSaveState("idle");
    setMessage("");
  };

  const updatePerson = (update: Partial<Person>) => {
    if (selectedIndex < 0) return;
    setPeople((current) => current.map((person, index) => index === selectedIndex ? { ...person, ...update } : person));
    markChanged();
  };

  const updateSocialLink = (linkIndex: number, update: Partial<SocialLink>) => {
    if (!selected) return;
    const socialLinks = selected.socialLinks.map((link, index) => index === linkIndex ? { ...link, ...update } : link);
    updatePerson({ socialLinks });
  };

  const addPerson = () => {
    const person = createPerson();
    setPeople((current) => [...current, person]);
    setSelectedId(person.id);
    markChanged();
  };

  const appendImportedVideo = (video: Video) => {
    setAvailableVideos((current) => current.some((item) => item.id === video.id) ? current : [...current, video]);
    if (!selected?.videoIds.includes(video.id)) updatePerson({ videoIds: [...(selected?.videoIds ?? []), video.id] });
  };

  const toggleVideo = (videoId: string) => {
    if (!selected) return;
    updatePerson({ videoIds: selected.videoIds.includes(videoId) ? selected.videoIds.filter((id) => id !== videoId) : [...selected.videoIds, videoId] });
  };

  const removePerson = () => {
    if (!selected || !window.confirm(`确定删除“${selected.name}”吗？保存后才会写入文件。`)) return;
    const remaining = people.filter((person) => person.id !== selected.id);
    setPeople(remaining);
    setSelectedId(remaining[Math.min(selectedIndex, remaining.length - 1)]?.id ?? "");
    markChanged();
  };

  const save = async () => {
    setSaveState("saving");
    setMessage("正在校验并保存……");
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
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(normalized),
      });
      const result = await response.json() as { ok?: boolean; people?: Person[]; error?: string };
      if (!response.ok || !result.ok || !result.people) throw new Error(result.error ?? "保存失败。");
      setPeople(result.people);
      setDirty(false);
      setSaveState("saved");
      setMessage("已保存到 content/people.json");
    } catch (error) {
      setSaveState("error");
      setMessage(error instanceof Error ? error.message : "保存失败。");
    }
  };

  return (
    <div className="people-manager">
      <aside className="manager-sidebar">
        <div className="manager-sidebar-heading">
          <strong>嘉宾档案</strong>
          <span>{people.length} 位</span>
        </div>
        <button className="manager-add-person" type="button" onClick={addPerson}>＋ 新增嘉宾</button>
        <nav aria-label="选择要编辑的嘉宾">
          {sortedPeople.map((person) => (
            <button
              key={person.id}
              type="button"
              className={person.id === selectedId ? "is-active" : ""}
              onClick={() => setSelectedId(person.id)}
            >
              <strong>{person.name}</strong>
              <span>{person.firstSeen}</span>
            </button>
          ))}
        </nav>
      </aside>

      <section className="manager-editor">
        {selected ? (
          <>
            <div className="manager-toolbar">
              <div>
                <strong>{selected.name}</strong>
                <span>{dirty ? "有尚未保存的修改" : "内容已同步"}</span>
              </div>
              <div className="manager-toolbar-actions">
                <button className="manager-delete" type="button" onClick={removePerson}>删除嘉宾</button>
                <button className="manager-save" type="button" onClick={save} disabled={saveState === "saving"}>
                  {saveState === "saving" ? "保存中…" : "保存全部修改"}
                </button>
              </div>
            </div>

            {message ? <p className={`manager-message is-${saveState}`} role="status">{message}</p> : null}

            <section className="manager-form-section">
              <header><span>01</span><div><h2>人物信息</h2><p>这些内容会用于嘉宾列表、人物详情、评分和小游戏。</p></div></header>
              <div className="manager-form-grid">
                <label><span>显示名称</span><input value={selected.name} onChange={(event) => updatePerson({ name: event.target.value })} /></label>
                <label><span>首次出现日期（大概）</span><input type="date" value={selected.firstSeen} onChange={(event) => updatePerson({ firstSeen: event.target.value })} /></label>
                <label><span>页面短地址</span><input value={selected.slug} onChange={(event) => updatePerson({ slug: event.target.value.toLowerCase() })} /><small>只能用小写英文、数字和短横线</small></label>
                <label className="manager-field-wide"><span>人物简介</span><textarea rows={4} value={selected.summary} onChange={(event) => updatePerson({ summary: event.target.value })} /><small>这段内容会用于人物卡片、详情页和 SEO。</small></label>
                <div className="manager-social-editor manager-field-wide">
                  <header>
                    <div><strong>社交账号</strong><small>主页链接可以留空，账号名称仍会正常显示。</small></div>
                    <button type="button" onClick={() => updatePerson({ socialLinks: [...selected.socialLinks, createSocialLink()] })}>＋ 添加账号</button>
                  </header>
                  {selected.socialLinks.map((link, linkIndex) => (
                    <div className="manager-social-row" key={`social-link-${linkIndex}`}>
                      <label><span>平台</span><input list={socialPlatformListId} value={link.platform} maxLength={30} placeholder="选择或输入平台" onChange={(event) => updateSocialLink(linkIndex, { platform: event.target.value })} /></label>
                      <label><span>账号名称</span><input value={link.handle} onChange={(event) => updateSocialLink(linkIndex, { handle: event.target.value })} /></label>
                      <label><span>主页链接（可选）</span><input type="url" value={link.url ?? ""} onChange={(event) => updateSocialLink(linkIndex, { url: event.target.value || undefined })} /></label>
                      <button type="button" aria-label={`删除 ${link.platform || "这个"}账号`} onClick={() => updatePerson({ socialLinks: selected.socialLinks.filter((_, index) => index !== linkIndex) })}>×</button>
                    </div>
                  ))}
                  <datalist id={socialPlatformListId}>
                    {socialPlatforms.map((platform) => <option value={platform} key={platform} />)}
                  </datalist>
                  {!selected.socialLinks.length ? <p>还没有社交账号。</p> : null}
                </div>
                <label className="manager-field-wide"><span>标签</span><input value={tagDrafts[selected.id] ?? selected.tags.join("、")} onChange={(event) => { const value = event.target.value; setTagDrafts((current) => ({ ...current, [selected.id]: value })); updatePerson({ tags: splitList(value) }); }} /><small>多个标签用逗号或顿号分隔</small></label>
                <ImageUploadField label="嘉宾列表照片" slug={selected.slug} imageName="timeline" value={selected.timelinePhoto} onChange={(path) => updatePerson({ timelinePhoto: path })} />
                <ImageUploadField label="女嘉宾照片（排行榜 / 弹窗）" slug={selected.slug} imageName="cover" value={selected.coverImage ?? ""} optional onChange={(path) => updatePerson({ coverImage: path || undefined })} />
              </div>
            </section>

            <section className="manager-form-section">
              <header>
                <span>02</span>
                <div><h2>关联视频</h2><p>视频资料来自全局视频库，可由多个嘉宾和行程共同使用。</p></div>
              </header>

              <BilibiliImporter
                key={selected.id}
                onImported={appendImportedVideo}
              />
              <div className="event-video-picker">
                {availableVideos.map((video) => (
                  <div key={video.id} className={selected.videoIds.includes(video.id) ? "is-selected" : ""}>
                    <label>
                      <input type="checkbox" checked={selected.videoIds.includes(video.id)} onChange={() => toggleVideo(video.id)} />
                      <span><a className="manager-video-title-link" href={video.bilibiliUrl} target="_blank" rel="noopener noreferrer">{video.title} ↗</a><small>{video.bvid} · {video.date}</small></span>
                    </label>
                  </div>
                ))}
              </div>
            </section>
          </>
        ) : (
          <div className="manager-empty">
            <p>目前没有嘉宾档案。</p>
            <button type="button" onClick={addPerson}>新增第一个嘉宾</button>
          </div>
        )}
      </section>
    </div>
  );
}
