"use client";

import { useId, useMemo, useState } from "react";
import type { HomeMoment, HomeMomentsConfig } from "@/lib/home-moments";
import type { Person, Video } from "@/lib/types";

type SaveState = "idle" | "saving" | "saved" | "warning" | "error";

type VideoUploadResult = {
  ok?: boolean;
  videoSrc?: string;
  posterSrc?: string;
  title?: string;
  error?: string;
};

const MAX_MOMENTS = 8;

function withNormalizedOrder(moments: HomeMoment[]) {
  return moments.map((moment, index) => ({ ...moment, order: (index + 1) * 10 }));
}

export function HomeMomentsManager({
  initialConfig,
  people,
  videos,
}: {
  initialConfig: HomeMomentsConfig;
  people: Person[];
  videos: Video[];
}) {
  const inputPrefix = useId();
  const [config, setConfig] = useState<HomeMomentsConfig>(() => ({
    ...structuredClone(initialConfig),
    moments: [...structuredClone(initialConfig.moments)].sort((a, b) => a.order - b.order),
  }));
  const [dirty, setDirty] = useState(false);
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [message, setMessage] = useState("");
  const [uploadingIndex, setUploadingIndex] = useState<number | null>(null);

  const availableVideos = useMemo(() => videos.map((video) => ({
    video,
    person: people.find((person) => person.videoIds.includes(video.id)),
  })), [people, videos]);

  const markChanged = () => {
    setDirty(true);
    setSaveState("idle");
    setMessage("");
  };

  const updateConfig = (update: Partial<HomeMomentsConfig>) => {
    setConfig((current) => ({ ...current, ...update }));
    markChanged();
  };

  const updateMoment = (index: number, update: Partial<HomeMoment>) => {
    setConfig((current) => ({
      ...current,
      moments: current.moments.map((moment, momentIndex) => momentIndex === index ? { ...moment, ...update } : moment),
    }));
    markChanged();
  };

  const addMoment = () => {
    if (config.moments.length >= MAX_MOMENTS) {
      setSaveState("error");
      setMessage(`首页轮播最多保存 ${MAX_MOMENTS} 段视频。`);
      return;
    }
    const usedIds = new Set(config.moments.map((moment) => moment.videoId));
    const firstAvailable = availableVideos.find(({ video }) => video.coverImage && !usedIds.has(video.id));
    if (!firstAvailable) {
      setSaveState("error");
      setMessage("没有可关联的人物视频，请先在“人物节点”中添加一条带封面的视频。");
      return;
    }
    setConfig((current) => ({
      ...current,
      moments: withNormalizedOrder([...current.moments, {
        videoId: firstAvailable.video.id,
        videoSrc: "",
        posterSrc: "",
        shortTitle: firstAvailable.video.title.slice(0, 24),
        order: (current.moments.length + 1) * 10,
        enabled: true,
        focus: { desktop: "50% 50%", mobile: "50% 50%" },
        messages: [],
      }]),
    }));
    markChanged();
  };

  const moveMoment = (index: number, offset: number) => {
    const targetIndex = index + offset;
    if (targetIndex < 0 || targetIndex >= config.moments.length) return;
    const moments = [...config.moments];
    [moments[index], moments[targetIndex]] = [moments[targetIndex], moments[index]];
    updateConfig({ moments: withNormalizedOrder(moments) });
  };

  const uploadVideo = async (index: number, file?: File) => {
    if (!file) return;
    setUploadingIndex(index);
    setSaveState("saving");
    setMessage(`正在转换“${file.name}”并生成首帧封面……`);
    try {
      const formData = new FormData();
      formData.set("file", file);
      const response = await fetch("/api/manage/home-video", { method: "POST", body: formData });
      const result = await response.json() as VideoUploadResult;
      if (!response.ok || !result.ok || !result.videoSrc || !result.posterSrc) {
        throw new Error(result.error ?? "视频上传失败。");
      }
      setConfig((current) => ({
        ...current,
        moments: current.moments.map((moment, momentIndex) => momentIndex === index ? {
          ...moment,
          videoSrc: result.videoSrc!,
          posterSrc: result.posterSrc!,
          shortTitle: moment.shortTitle || (result.title ?? "新片段").slice(0, 24),
        } : moment),
      }));
      setDirty(true);
      setSaveState("warning");
      setMessage("视频和首帧已生成，请确认预览并保存首页轮播设置。");
    } catch (error) {
      setSaveState("error");
      setMessage(error instanceof Error ? error.message : "视频上传失败。");
    } finally {
      setUploadingIndex(null);
    }
  };

  const save = async () => {
    setSaveState("saving");
    setMessage("正在校验并保存首页轮播……");
    try {
      const normalized: HomeMomentsConfig = {
        intervalMs: config.intervalMs,
        moments: withNormalizedOrder(config.moments).map((moment) => ({
          ...moment,
          shortTitle: moment.shortTitle.trim(),
          focus: {
            desktop: moment.focus.desktop.trim(),
            mobile: moment.focus.mobile.trim(),
          },
          messages: moment.messages.map((item) => item.trim()).filter(Boolean),
        })),
      };
      const response = await fetch("/api/manage/home-moments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(normalized),
      });
      const result = await response.json() as { ok?: boolean; config?: HomeMomentsConfig; error?: string };
      if (!response.ok || !result.ok || !result.config) throw new Error(result.error ?? "保存失败。");
      setConfig(result.config);
      setDirty(false);
      setSaveState("saved");
      setMessage("首页轮播已保存。刷新首页即可看到更新。");
    } catch (error) {
      setSaveState("error");
      setMessage(error instanceof Error ? error.message : "保存失败。");
    }
  };

  return (
    <section className="home-moments-manager">
      <div className="manager-toolbar">
        <div>
          <strong>首页视频轮播</strong>
          <span>{dirty ? "有尚未保存的修改" : `${config.moments.length} 段素材，内容已同步`}</span>
        </div>
        <div className="manager-toolbar-actions">
          <button type="button" onClick={addMoment} disabled={uploadingIndex !== null}>＋ 新增片段</button>
          <button className="manager-save" type="button" onClick={() => void save()} disabled={saveState === "saving" || uploadingIndex !== null}>
            {saveState === "saving" && uploadingIndex === null ? "保存中…" : "保存轮播设置"}
          </button>
        </div>
      </div>

      {message ? <p className={`manager-message is-${saveState}`} role="status">{message}</p> : null}

      <section className="manager-form-section">
        <header><span>01</span><div><h2>轮播设置</h2><p>首页会按下方顺序自动切换已启用的片段。</p></div></header>
        <div className="manager-form-grid">
          <label><span>自动切换间隔（秒）</span><input type="number" min={5} max={15} value={config.intervalMs / 1000} onChange={(event) => updateConfig({ intervalMs: Number(event.target.value) * 1000 })} /><small>可设置 5–15 秒</small></label>
        </div>
      </section>

      <section className="manager-form-section">
        <header><span>02</span><div><h2>视频素材</h2><p>最多 8 段；上传后会压缩至适合网页播放的 MP4，并自动截取首帧。</p></div></header>
        <div className="manager-moment-list">
          {config.moments.map((moment, index) => {
            const selected = availableVideos.find(({ video }) => video.id === moment.videoId);
            const selectedElsewhere = new Set(config.moments.filter((_, otherIndex) => otherIndex !== index).map((item) => item.videoId));
            const inputId = `${inputPrefix}-video-${index}`;
            return (
              <article className="manager-moment" key={`${moment.order}-${index}`}>
        <header>
                  <div className="manager-moment-number">{String(index + 1).padStart(2, "0")}</div>
                  <div><strong>{moment.shortTitle || "未命名片段"}</strong><span>{selected ? <a className="manager-video-title-link" href={selected.video.bilibiliUrl} target="_blank" rel="noopener noreferrer">{selected.person?.name ?? "未关联嘉宾"} · {selected.video.title} ↗</a> : "尚未关联视频库"}</span></div>
                  <label className="manager-moment-enabled"><input type="checkbox" checked={moment.enabled} onChange={(event) => updateMoment(index, { enabled: event.target.checked })} />启用</label>
                  <div className="manager-moment-order">
                    <button type="button" onClick={() => moveMoment(index, -1)} disabled={index === 0 || uploadingIndex !== null} aria-label="向前移动">↑</button>
                    <button type="button" onClick={() => moveMoment(index, 1)} disabled={index === config.moments.length - 1 || uploadingIndex !== null} aria-label="向后移动">↓</button>
                  </div>
                </header>

                <div className="manager-moment-body">
                  <div className="manager-moment-preview">
                    {moment.videoSrc ? <video controls muted preload="metadata" poster={moment.posterSrc || undefined} src={moment.videoSrc} /> : <span>请上传视频素材</span>}
                    <label className={`manager-upload-button ${uploadingIndex === index ? "is-disabled" : ""}`} htmlFor={inputId}>
                      {uploadingIndex === index ? "正在转换…" : moment.videoSrc ? "更换视频" : "上传视频"}
                    </label>
                    <input
                      id={inputId}
                      type="file"
                      accept="video/mp4,video/quicktime,video/x-m4v,video/webm,video/x-matroska,.mp4,.mov,.m4v,.webm,.mkv"
                      disabled={uploadingIndex !== null}
                      onChange={(event) => {
                        void uploadVideo(index, event.target.files?.[0]);
                        event.target.value = "";
                      }}
                    />
                    <small>{moment.videoSrc || "支持 MP4、MOV、M4V、WebM、MKV，最大 300MB"}</small>
                  </div>

                  <div className="manager-form-grid manager-moment-fields">
                    <label className="manager-field-wide"><span>关联视频库</span><select value={moment.videoId} onChange={(event) => updateMoment(index, { videoId: event.target.value })}>
                      {availableVideos.map(({ video, person }) => <option key={video.id} value={video.id} disabled={!video.coverImage || selectedElsewhere.has(video.id)}>{person ? `${person.name} · ` : ""}{video.title}{video.coverImage ? "" : "（缺少封面）"}</option>)}
                    </select><small>用于显示日期和“观看原片”链接；未关联嘉宾的视频也可使用。</small></label>
                    <label className="manager-field-wide"><span>轮播标题</span><input value={moment.shortTitle} maxLength={24} onChange={(event) => updateMoment(index, { shortTitle: event.target.value })} /></label>
                    <label><span>桌面端画面焦点</span><input value={moment.focus.desktop} placeholder="50% 50%" onChange={(event) => updateMoment(index, { focus: { ...moment.focus, desktop: event.target.value } })} /></label>
                    <label><span>手机端画面焦点</span><input value={moment.focus.mobile} placeholder="50% 50%" onChange={(event) => updateMoment(index, { focus: { ...moment.focus, mobile: event.target.value } })} /></label>
                    <label className="manager-field-wide"><span>预设弹幕</span><textarea rows={4} value={moment.messages.join("\n")} placeholder="每行一条，最多 8 条" onChange={(event) => updateMoment(index, { messages: event.target.value.split(/\r?\n/) })} /><small>每条最多 40 个字。</small></label>
                  </div>
                </div>

                <footer>
                  <small>{moment.posterSrc ? `首帧：${moment.posterSrc}` : "尚未生成首帧封面"}</small>
                  <button type="button" disabled={uploadingIndex !== null} onClick={() => {
                    if (!window.confirm(`从轮播中移除“${moment.shortTitle || "这个片段"}”吗？已上传的素材文件会保留。`)) return;
                    updateConfig({ moments: withNormalizedOrder(config.moments.filter((_, momentIndex) => momentIndex !== index)) });
                  }}>移除片段</button>
                </footer>
              </article>
            );
          })}
          {!config.moments.length ? <p className="manager-no-videos">还没有轮播片段，点击“新增片段”开始配置。</p> : null}
        </div>
      </section>
    </section>
  );
}
