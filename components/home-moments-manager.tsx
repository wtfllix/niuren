"use client";

import Image from "next/image";
import { useId, useMemo, useState } from "react";
import { ContentHistoryPanel } from "@/components/manage/content-history-panel";
import { useLocalEditor } from "@/components/manage/use-local-editor";
import type { HomeMoment, HomeMomentsConfig, HomePromotion } from "@/lib/home-moments";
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
  initialVersion,
}: {
  initialConfig: HomeMomentsConfig;
  people: Person[];
  videos: Video[];
  initialVersion: string;
}) {
  const editor = useLocalEditor(initialVersion);
  const inputPrefix = useId();
  const [config, setConfig] = useState<HomeMomentsConfig>(() => ({
    ...structuredClone(initialConfig),
    moments: [...structuredClone(initialConfig.moments)].sort((a, b) => a.order - b.order),
  }));
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [message, setMessage] = useState("");
  const [uploadingIndex, setUploadingIndex] = useState<number | null>(null);
  const [promotionUploading, setPromotionUploading] = useState(false);

  const availableVideos = useMemo(() => videos.map((video) => ({
    video,
    person: people.find((person) => person.videoIds.includes(video.id)),
  })), [people, videos]);

  const markChanged = () => {
    editor.markChanged();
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

  const updatePromotion = (update: Partial<HomePromotion>) => {
    setConfig((current) => ({
      ...current,
      promotion: { ...current.promotion, ...update },
    }));
    markChanged();
  };

  const uploadPromotionImage = async (file?: File) => {
    if (!file) return;
    setPromotionUploading(true);
    setSaveState("saving");
    setMessage(`正在上传活动海报“${file.name}”……`);
    try {
      const formData = new FormData();
      formData.set("file", file);
      formData.set("slug", config.promotion.id);
      formData.set("name", "hero");
      formData.set("collection", "home-promotions");
      const response = await fetch("/api/manage/images", { method: "POST", body: formData });
      const result = await response.json() as { ok?: boolean; path?: string; error?: string };
      if (!response.ok || !result.ok || !result.path) throw new Error(result.error ?? "活动海报上传失败。");
      updatePromotion({ imageSrc: result.path });
      setSaveState("warning");
      setMessage("活动海报已上传，请确认预览并保存首页轮播设置。");
    } catch (error) {
      setSaveState("error");
      setMessage(error instanceof Error ? error.message : "活动海报上传失败。");
    } finally {
      setPromotionUploading(false);
    }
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
    const targetVideoId = config.moments[index]?.videoId;
    if (!targetVideoId) return;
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
        moments: current.moments.map((moment) => moment.videoId === targetVideoId ? {
          ...moment,
          videoSrc: result.videoSrc!,
          posterSrc: result.posterSrc!,
          shortTitle: moment.shortTitle || (result.title ?? "新片段").slice(0, 24),
        } : moment),
      }));
      editor.markChanged();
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
    const savedRevision = editor.beginSave();
    setSaveState("saving");
    setMessage("正在校验并保存首页轮播……");
    try {
      const normalized: HomeMomentsConfig = {
        intervalMs: config.intervalMs,
        promotion: {
          ...config.promotion,
          id: config.promotion.id.trim(),
          eyebrow: config.promotion.eyebrow.trim(),
          shortTitle: config.promotion.shortTitle.trim(),
          headline: config.promotion.headline.trim(),
          description: config.promotion.description.trim(),
          imageSrc: config.promotion.imageSrc.trim(),
          href: config.promotion.href.trim(),
          actionLabel: config.promotion.actionLabel.trim(),
          focus: {
            desktop: config.promotion.focus.desktop.trim(),
            mobile: config.promotion.focus.mobile.trim(),
          },
        },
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
        headers: { "Content-Type": "application/json", "If-Match": `"${editor.version}"` },
        body: JSON.stringify(normalized),
      });
      const result = await response.json() as { ok?: boolean; config?: HomeMomentsConfig; error?: string; version?: string };
      if (!response.ok || !result.ok || !result.config || !result.version) throw new Error(result.error ?? "保存失败。");
      const stillClean = editor.completeSave(savedRevision, result.version);
      if (stillClean) setConfig(result.config);
      setSaveState(stillClean ? "saved" : "warning");
      setMessage(stillClean ? "首页轮播已保存到本地文件。素材已上传，但线上仍需部署后才更新。" : "文件已保存，但保存期间继续编辑的内容仍未保存。请再次保存。");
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
          <span>{editor.dirty ? "有尚未保存的修改" : `${config.moments.length} 段素材，内容已同步`}</span>
        </div>
        <div className="manager-toolbar-actions">
          <button type="button" onClick={addMoment} disabled={uploadingIndex !== null || promotionUploading}>＋ 新增片段</button>
          <button className="manager-save" type="button" onClick={() => void save()} disabled={saveState === "saving" || uploadingIndex !== null || promotionUploading}>
            {saveState === "saving" && uploadingIndex === null && !promotionUploading ? "保存中…" : "保存轮播设置"}
          </button>
        </div>
      </div>

      {message ? <p className={`manager-message is-${saveState}`} role="status">{message}</p> : null}
      <ContentHistoryPanel file="home-moments.json" version={editor.version} disabled={saveState === "saving" || uploadingIndex !== null || promotionUploading} onRestored={(version) => { editor.completeSave(editor.beginSave(), version); window.location.reload(); }} />

      <section className="manager-form-section">
        <header><span>01</span><div><h2>轮播设置</h2><p>首页会按下方顺序自动切换已启用的片段。</p></div></header>
        <div className="manager-form-grid">
          <label><span>自动切换间隔（秒）</span><input type="number" min={5} max={15} value={config.intervalMs / 1000} onChange={(event) => updateConfig({ intervalMs: Number(event.target.value) * 1000 })} /><small>可设置 5–15 秒</small></label>
        </div>
      </section>

      <section className="manager-form-section">
        <header><span>02</span><div><h2>活动入口</h2><p>活动会作为一项加入首页轮播，入口按钮跳转到指定站内页面。</p></div></header>
        <article className="manager-moment">
          <header>
            <div className="manager-moment-number">活动</div>
            <div><strong>{config.promotion.shortTitle || "未命名活动"}</strong><span>{config.promotion.href || "尚未设置入口"}</span></div>
            <label className="manager-moment-enabled"><input type="checkbox" checked={config.promotion.enabled} onChange={(event) => updatePromotion({ enabled: event.target.checked })} />启用</label>
          </header>
          <div className="manager-moment-body">
            <div className="manager-moment-preview">
              {config.promotion.imageSrc.startsWith("/images/")
                ? <Image src={config.promotion.imageSrc} alt="" width={1600} height={700} sizes="(max-width: 980px) 360px, 32vw" unoptimized />
                : <span>请填写有效的活动海报路径</span>}
              <label className={`manager-upload-button ${promotionUploading ? "is-disabled" : ""}`} htmlFor={`${inputPrefix}-promotion-image`}>
                {promotionUploading ? "上传中…" : "上传活动海报"}
              </label>
              <input
                id={`${inputPrefix}-promotion-image`}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/avif"
                disabled={promotionUploading || uploadingIndex !== null}
                onChange={(event) => {
                  void uploadPromotionImage(event.target.files?.[0]);
                  event.target.value = "";
                }}
              />
              <small>{config.promotion.imageSrc || "支持 JPG、PNG、WebP、AVIF，最大 5MB。"}</small>
            </div>
            <div className="manager-form-grid manager-moment-fields">
              <label><span>活动 ID</span><input value={config.promotion.id} maxLength={80} onChange={(event) => updatePromotion({ id: event.target.value.toLowerCase() })} /><small>只能使用小写字母、数字和连字符。</small></label>
              <label><span>轮播位置</span><select value={config.promotion.placement} onChange={(event) => updatePromotion({ placement: event.target.value as HomePromotion["placement"] })}><option value="first">第一项</option><option value="last">最后一项</option></select></label>
              <label className="manager-field-wide"><span>眉题</span><input value={config.promotion.eyebrow} maxLength={40} onChange={(event) => updatePromotion({ eyebrow: event.target.value })} /></label>
              <label className="manager-field-wide"><span>轮播标题</span><input value={config.promotion.shortTitle} maxLength={32} onChange={(event) => updatePromotion({ shortTitle: event.target.value })} /></label>
              <label className="manager-field-wide"><span>海报主标题</span><input value={config.promotion.headline} maxLength={32} onChange={(event) => updatePromotion({ headline: event.target.value })} /></label>
              <label className="manager-field-wide"><span>海报说明</span><input value={config.promotion.description} maxLength={80} onChange={(event) => updatePromotion({ description: event.target.value })} /></label>
              <label><span>按钮文字</span><input value={config.promotion.actionLabel} maxLength={16} onChange={(event) => updatePromotion({ actionLabel: event.target.value })} /></label>
              <label><span>站内入口路径</span><input value={config.promotion.href} placeholder="/games/example" onChange={(event) => updatePromotion({ href: event.target.value })} /></label>
              <label className="manager-field-wide"><span>活动海报路径</span><input value={config.promotion.imageSrc} placeholder="/images/home-promotions/..." onChange={(event) => updatePromotion({ imageSrc: event.target.value })} /></label>
              <label><span>桌面端画面焦点</span><input value={config.promotion.focus.desktop} placeholder="50% 50%" onChange={(event) => updatePromotion({ focus: { ...config.promotion.focus, desktop: event.target.value } })} /></label>
              <label><span>手机端画面焦点</span><input value={config.promotion.focus.mobile} placeholder="50% 50%" onChange={(event) => updatePromotion({ focus: { ...config.promotion.focus, mobile: event.target.value } })} /></label>
            </div>
          </div>
        </article>
      </section>

      <section className="manager-form-section">
        <header><span>03</span><div><h2>视频素材</h2><p>最多 8 段；上传后会压缩至适合网页播放的 MP4，并自动截取首帧。</p></div></header>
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
