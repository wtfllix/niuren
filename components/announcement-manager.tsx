"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";

type AdminAnnouncement = {
  id: string;
  title: string;
  content: string;
  imageUrl: string | null;
  imageAlt: string | null;
  version: number;
  startsAt: string | null;
  endsAt: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
};

type Draft = Pick<AdminAnnouncement, "id" | "title" | "content" | "version" | "isActive"> & { imageUrl: string; imageAlt: string; startsAt: string; endsAt: string };
const emptyDraft = (): Draft => ({ id: "", title: "", content: "", imageUrl: "", imageAlt: "", version: 1, startsAt: "", endsAt: "", isActive: false });
const localDateTime = (value: string | null) => value ? new Date(new Date(value).getTime() - new Date(value).getTimezoneOffset() * 60_000).toISOString().slice(0, 16) : "";
const apiDateTime = (value: string) => value ? new Date(value).toISOString() : null;

export function AnnouncementManager() {
  const [announcements, setAnnouncements] = useState<AdminAnnouncement[]>([]);
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [message, setMessage] = useState("");
  const busy = saving || uploading;

  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/manage/announcements", { cache: "no-store" });
      const payload = await response.json() as { announcements?: AdminAnnouncement[]; error?: string };
      if (!response.ok || !payload.announcements) throw new Error(payload.error || "公告列表读取失败。");
      setAnnouncements(payload.announcements);
      setMessage("");
    } catch (error) { setMessage(error instanceof Error ? error.message : "公告列表读取失败。"); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  function edit(item: AdminAnnouncement) {
    setDraft({ id: item.id, title: item.title, content: item.content, imageUrl: item.imageUrl ?? "", imageAlt: item.imageAlt ?? "", version: item.version, startsAt: localDateTime(item.startsAt), endsAt: localDateTime(item.endsAt), isActive: item.isActive });
    setMessage("");
  }

  async function uploadImage(file: File) {
    if (busy) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || !file.size || file.size > 5 * 1024 * 1024) {
      setMessage("请选择 5MB 以内的 JPG、PNG 或 WebP 图片。");
      return;
    }
    setUploading(true); setMessage("");
    try {
      const form = new FormData();
      form.set("file", file);
      const response = await fetch("/api/manage/announcements/images", { method: "POST", body: form });
      const payload = await response.json() as { url?: string; error?: string };
      if (!response.ok || !payload.url) throw new Error(payload.error || "图片上传失败。");
      setDraft((current) => ({ ...current, imageUrl: payload.url! }));
      setMessage("图片已上传，请填写图片说明并保存公告。");
    } catch (error) { setMessage(error instanceof Error ? error.message : "图片上传失败，请稍后重试。"); }
    finally { setUploading(false); }
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setSaving(true); setMessage("");
    try {
      const response = await fetch("/api/manage/announcements", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...(draft.id ? { id: draft.id } : {}), title: draft.title, content: draft.content, imageUrl: draft.imageUrl.trim() || null, imageAlt: draft.imageAlt.trim() || null, version: draft.version, startsAt: apiDateTime(draft.startsAt), endsAt: apiDateTime(draft.endsAt), isActive: draft.isActive }),
      });
      const payload = await response.json() as { announcement?: AdminAnnouncement; error?: string };
      if (!response.ok || !payload.announcement) throw new Error(payload.error || "公告保存失败。");
      await load();
      edit(payload.announcement);
      setMessage("公告已保存。版本不变时，已确认用户不会重复看到；重要修改请提升版本。");
    } catch (error) { setMessage(error instanceof Error ? error.message : "公告保存失败。"); }
    finally { setSaving(false); }
  }

  return <section className="announcement-manager">
    <aside>
      <button type="button" disabled={busy} className="announcement-manager-new" onClick={() => { setDraft(emptyDraft()); setMessage(""); }}>新建公告</button>
      {loading ? <p>正在读取公告…</p> : announcements.length ? announcements.map((item) => <button type="button" disabled={busy} key={item.id} className={draft.id === item.id ? "is-active" : undefined} onClick={() => edit(item)}><strong>{item.title}</strong><span>v{item.version} · {item.isActive ? "已启用" : "未启用"}</span></button>) : <p>还没有公告。</p>}
    </aside>
    <form onSubmit={(event) => void save(event)}>
      <header><div><strong>{draft.id ? "编辑公告" : "新建公告"}</strong><span>受众固定为“已登录用户”，且必须明确确认。</span></div><button type="submit" disabled={busy}>{uploading ? "正在上传图片…" : saving ? "正在保存…" : "保存公告"}</button></header>
      <fieldset disabled={busy} className="announcement-manager-fields">
        <div className="manager-form-grid">
          <label className="manager-field-wide"><span>公告标题</span><input required maxLength={120} value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} /></label>
          <label className="manager-field-wide"><span>公告正文</span><textarea required rows={9} maxLength={5000} value={draft.content} onChange={(event) => setDraft({ ...draft, content: event.target.value })} /></label>
          <div className="manager-field-wide announcement-manager-image">
            <label><span>公告图片（可选）</span><input type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) void uploadImage(file);
            }} /><small>支持 JPG、PNG、WebP，大小不超过 5MB，宽高不超过 4096px。上传后请保存公告。</small></label>
            {draft.imageUrl ? <>
              <div className="announcement-manager-preview">
                {/* eslint-disable-next-line @next/next/no-img-element -- Validated same-origin announcement images. */}
                <img src={draft.imageUrl} alt={draft.imageAlt || "公告配图预览"} />
              </div>
              <button type="button" onClick={() => setDraft((current) => ({ ...current, imageUrl: "", imageAlt: "" }))}>移除配图</button>
            </> : null}
          </div>
          <label className="manager-field-wide"><span>图片说明（配图时必填）</span><input required={Boolean(draft.imageUrl)} maxLength={300} placeholder="简要描述图片内容" value={draft.imageAlt} onChange={(event) => setDraft({ ...draft, imageAlt: event.target.value })} /></label>
          <label><span>版本</span><input type="number" min={1} max={1_000_000} required value={draft.version} onChange={(event) => setDraft({ ...draft, version: Number(event.target.value) })} /><small>重大内容更新时递增，才会要求用户重新确认。</small></label>
          <label><span>受众</span><input value="登录用户" disabled /></label>
          <label><span>开始时间（可选）</span><input type="datetime-local" value={draft.startsAt} onChange={(event) => setDraft({ ...draft, startsAt: event.target.value })} /></label>
          <label><span>结束时间（可选）</span><input type="datetime-local" value={draft.endsAt} onChange={(event) => setDraft({ ...draft, endsAt: event.target.value })} /></label>
          <label className="manager-checkbox"><input type="checkbox" checked={draft.isActive} onChange={(event) => setDraft({ ...draft, isActive: event.target.checked })} /><span>启用公告</span></label>
        </div>
      </fieldset>
      {message ? <p className="manager-message" role="status">{message}</p> : null}
    </form>
  </section>;
}
