"use client";

import Image from "next/image";
import { useId, useMemo, useState } from "react";
import type { Person, SocialLink, Video } from "@/lib/types";

type PeopleManagerProps = {
  initialPeople: Person[];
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
    summary: "请填写人物简介。",
    firstSeen,
    tags: [firstSeen.slice(0, 4)],
    timelinePhoto: "/images/people/guest-a/timeline.svg",
    coverImage: "/images/people/guest-a/timeline.svg",
    isDemo: false,
    socialLinks: [],
    sources: [],
    videos: [],
  };
}

function createVideo(person: Person): Video {
  return {
    id: `video_${Date.now().toString(36)}`,
    title: "新视频",
    date: person.firstSeen,
    description: "请填写视频简介。",
    bilibiliUrl: "https://www.bilibili.com/",
    sourceLabel: "Bilibili",
    coverImage: undefined,
  };
}

function createSocialLink(): SocialLink {
  return { platform: "", handle: "账号名称", url: undefined };
}

function BilibiliImporter({
  person,
  onImported,
}: {
  person: Person;
  onImported: (video: Video) => void;
}) {
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const importVideo = async () => {
    if (!input.trim()) {
      setStatus({ type: "error", text: "请先粘贴 B站链接或 BV 号。" });
      return;
    }

    setLoading(true);
    setStatus(null);
    try {
      const videoId = `video_${Date.now().toString(36)}_${crypto.randomUUID().slice(0, 8)}`;
      const existingBvids = person.videos
        .map((video) => video.bilibiliUrl.match(/BV[0-9A-Za-z]{10}/)?.[0])
        .filter((value): value is string => Boolean(value));
      const response = await fetch("/api/manage/bilibili", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ input, slug: person.slug, videoId, existingBvids }),
      });
      const result = await response.json() as { ok?: boolean; video?: Video; error?: string };
      if (!response.ok || !result.ok || !result.video) throw new Error(result.error ?? "自动读取失败。");
      onImported(result.video);
      setInput("");
      setStatus({ type: "success", text: `已读取“${result.video.title}”，日期采用 B站发布日期，可继续修改。` });
    } catch (error) {
      setStatus({ type: "error", text: error instanceof Error ? error.message : "自动读取失败。" });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="manager-bilibili-importer">
      <div>
        <strong>从 B站链接自动添加</strong>
        <span>支持完整视频地址、BV 号和 b23.tv 分享短链</span>
      </div>
      <div className="manager-bilibili-import-row">
        <input
          value={input}
          onChange={(event) => setInput(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !loading) void importVideo();
          }}
          placeholder="粘贴 https://www.bilibili.com/video/BV..."
          maxLength={500}
        />
        <button type="button" onClick={() => void importVideo()} disabled={loading}>
          {loading ? "正在读取…" : "读取并添加"}
        </button>
      </div>
      {status ? <p className={`is-${status.type}`} role="status">{status.text}</p> : null}
    </div>
  );
}

export function PeopleManager({ initialPeople }: PeopleManagerProps) {
  const socialPlatformListId = useId();
  const [people, setPeople] = useState<Person[]>(() => structuredClone(initialPeople));
  const [selectedId, setSelectedId] = useState(initialPeople[0]?.id ?? "");
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [message, setMessage] = useState("");
  const [dirty, setDirty] = useState(false);
  const [aliasDrafts, setAliasDrafts] = useState<Record<string, string>>({});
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

  const updateVideo = (videoIndex: number, update: Partial<Video>) => {
    if (!selected) return;
    const videos = selected.videos.map((video, index) => index === videoIndex ? { ...video, ...update } : video);
    updatePerson({ videos });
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
    setPeople((current) => current.map((person) => (
      person.id === selectedId ? { ...person, videos: [...person.videos, video] } : person
    )));
    markChanged();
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
        videos: person.videos.map((video) => ({
          ...video,
          sourceLabel: video.sourceLabel?.trim() || undefined,
          coverImage: video.coverImage?.trim() || undefined,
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
          <strong>时间轴节点</strong>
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
                <button className="manager-delete" type="button" onClick={removePerson}>删除节点</button>
                <button className="manager-save" type="button" onClick={save} disabled={saveState === "saving"}>
                  {saveState === "saving" ? "保存中…" : "保存全部修改"}
                </button>
              </div>
            </div>

            {message ? <p className={`manager-message is-${saveState}`} role="status">{message}</p> : null}

            <section className="manager-form-section">
              <header><span>01</span><div><h2>人物信息</h2><p>这些内容会出现在时间轴节点和弹窗左侧。</p></div></header>
              <div className="manager-form-grid">
                <label><span>显示名称</span><input value={selected.name} onChange={(event) => updatePerson({ name: event.target.value })} /></label>
                <label><span>首次出现日期</span><input type="date" value={selected.firstSeen} onChange={(event) => updatePerson({ firstSeen: event.target.value })} /></label>
                <label><span>页面短地址</span><input value={selected.slug} onChange={(event) => updatePerson({ slug: event.target.value.toLowerCase() })} /><small>只能用小写英文、数字和短横线</small></label>
                <label><span>别名</span><input value={aliasDrafts[selected.id] ?? selected.aliases.join("、")} onChange={(event) => { const value = event.target.value; setAliasDrafts((current) => ({ ...current, [selected.id]: value })); updatePerson({ aliases: splitList(value) }); }} /><small>多个别名用逗号或顿号分隔</small></label>
                <label className="manager-field-wide"><span>人物简介</span><textarea rows={4} value={selected.summary} onChange={(event) => updatePerson({ summary: event.target.value })} /><small>这段内容会用于节点弹窗、人物卡片、详情页和 SEO。</small></label>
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
                <ImageUploadField label="时间轴合照" slug={selected.slug} imageName="timeline" value={selected.timelinePhoto} onChange={(path) => updatePerson({ timelinePhoto: path })} />
                <ImageUploadField label="女嘉宾照片（排行榜 / 弹窗）" slug={selected.slug} imageName="cover" value={selected.coverImage ?? ""} optional onChange={(path) => updatePerson({ coverImage: path || undefined })} />
                <label className="manager-checkbox"><input type="checkbox" checked={selected.isDemo} onChange={(event) => updatePerson({ isDemo: event.target.checked })} /><span>标记为演示人物</span></label>
              </div>
            </section>

            <section className="manager-form-section">
              <header>
                <span>02</span>
                <div><h2>Bilibili 视频</h2><p>这些内容会出现在弹窗右侧。</p></div>
                <button type="button" onClick={() => updatePerson({ videos: [...selected.videos, createVideo(selected)] })}>＋ 手动添加</button>
              </header>

              <BilibiliImporter
                key={selected.id}
                person={selected}
                onImported={appendImportedVideo}
              />
              <div className="manager-video-editor-list">
                {selected.videos.map((video, videoIndex) => (
                  <details key={video.id} open={selected.videos.length < 3}>
                    <summary><strong>{video.title || "未命名视频"}</strong><span>{video.date}</span></summary>
                    <div className="manager-form-grid">
                      <label className="manager-field-wide"><span>视频标题</span><input value={video.title} onChange={(event) => updateVideo(videoIndex, { title: event.target.value })} /></label>
                      <label><span>视频日期</span><input type="date" value={video.date} onChange={(event) => updateVideo(videoIndex, { date: event.target.value })} /></label>
                      <label><span>来源名称</span><input value={video.sourceLabel ?? ""} onChange={(event) => updateVideo(videoIndex, { sourceLabel: event.target.value })} /></label>
                      <label className="manager-field-wide"><span>Bilibili 链接</span><input type="url" value={video.bilibiliUrl} onChange={(event) => updateVideo(videoIndex, { bilibiliUrl: event.target.value })} /></label>
                      <label className="manager-field-wide"><span>视频简介</span><textarea rows={3} value={video.description} onChange={(event) => updateVideo(videoIndex, { description: event.target.value })} /></label>
                      <ImageUploadField label="视频封面（可选）" slug={selected.slug} imageName={`video-${video.id}`} value={video.coverImage ?? ""} optional onChange={(path) => updateVideo(videoIndex, { coverImage: path || undefined })} />
                      <button
                        className="manager-remove-video"
                        type="button"
                        onClick={() => updatePerson({ videos: selected.videos.filter((_, index) => index !== videoIndex) })}
                      >
                        删除这条视频
                      </button>
                    </div>
                  </details>
                ))}
                {!selected.videos.length ? <p className="manager-no-videos">暂时没有视频，点击上方“添加视频”即可。</p> : null}
              </div>
            </section>
          </>
        ) : (
          <div className="manager-empty">
            <p>目前没有人物节点。</p>
            <button type="button" onClick={addPerson}>新增第一个嘉宾</button>
          </div>
        )}
      </section>
    </div>
  );
}
