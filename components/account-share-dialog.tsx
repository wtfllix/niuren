"use client";

import { toPng } from "html-to-image";
import { createPortal } from "react-dom";
import { useEffect, useRef, useState } from "react";
import { Download, Share2, X } from "lucide-react";
import { AccountPassport } from "@/components/account-passport";
import type { Honor } from "@/lib/account-honors";
import type { NiuResidence } from "@/lib/account-residences";

type AccountShareDialogProps = {
  email: string;
  memberName: string;
  niuAddress: NiuResidence;
  honors: Honor[];
  publicNumber: number;
  joinedAt?: string;
  residentStatusLabel: string;
  avatarUrl?: string;
  onAvatarClick: () => void;
  onClose: () => void;
};

function downloadDataUrl(dataUrl: string, filename: string) {
  const link = document.createElement("a");
  link.href = dataUrl;
  link.download = `${filename}.png`;
  link.click();
}

export function AccountShareDialog({ onClose, ...passportProps }: AccountShareDialogProps) {
  const previewViewportRef = useRef<HTMLDivElement>(null);
  const previewContentRef = useRef<HTMLDivElement>(null);
  const sharePreviewRef = useRef<HTMLDivElement>(null);
  const permitPageRef = useRef<HTMLElement>(null);
  const coverPageRef = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState<"double" | "front" | "back" | null>(null);
  const [error, setError] = useState("");
  const [previewScale, setPreviewScale] = useState(1);
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    dialog?.showModal();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { dialog?.close(); document.body.style.overflow = previousOverflow; };
  }, []);

  async function waitForImages(target: HTMLElement) {
    await Promise.all(Array.from(target.querySelectorAll("img")).map(async (image) => {
      if (!image.complete) {
        await new Promise<void>((resolve) => {
          const finish = () => resolve();
          image.addEventListener("load", finish, { once: true });
          image.addEventListener("error", finish, { once: true });
        });
      }
      await image.decode().catch(() => undefined);
    }));
  }

  function waitForPaint() {
    return new Promise<void>((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
    });
  }

  useEffect(() => {
    const viewport = previewViewportRef.current;
    const content = previewContentRef.current;
    if (!viewport || !content) return;
    const updateScale = () => {
      const availableWidth = viewport.clientWidth;
      const availableHeight = viewport.clientHeight;
      const contentWidth = content.scrollWidth;
      const contentHeight = content.scrollHeight;
      if (!availableWidth || !availableHeight || !contentWidth || !contentHeight) return;
      setPreviewScale(Math.min(1, availableWidth / contentWidth, availableHeight / contentHeight));
    };
    const observer = new ResizeObserver(updateScale);
    observer.observe(viewport);
    observer.observe(content);
    updateScale();
    return () => observer.disconnect();
  }, []);

  async function exportImage(kind: "double" | "front" | "back") {
    if (busy) return;
    setBusy(kind);
    setError("");
    try {
      await document.fonts.ready;
      const target = kind === "double" ? sharePreviewRef.current : kind === "front" ? coverPageRef.current : permitPageRef.current;
      if (!target) throw new Error("分享图预览尚未准备好，请稍后再试。");
      await waitForImages(target);
      await waitForPaint();
      const dataUrl = await toPng(target, { pixelRatio: kind === "double" ? 2 : 3, cacheBust: true, includeQueryParams: true });
      downloadDataUrl(dataUrl, `三千牛棚-居住许可-${kind === "double" ? "双页分享图" : kind === "front" ? "封面" : "信息页"}`);
    } catch (exportError) {
      setError(exportError instanceof Error ? exportError.message : "图片生成失败，请稍后再试。");
    } finally {
      setBusy(null);
    }
  }

  return createPortal(
    <dialog
      ref={dialogRef}
      className="account-dialog account-share-dialog"
      aria-labelledby="account-share-dialog-title"
      onCancel={(event) => { event.preventDefault(); onClose(); }}
      onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}
    >
      <header className="account-share-dialog-header">
        <div><h2 id="account-share-dialog-title">分享我的居住许可</h2><p>生成属于你的牛棚居住许可分享图</p></div>
        <button type="button" className="account-icon" aria-label="关闭" title="关闭" onClick={onClose}><X size={20} /></button>
      </header>
      <p className="account-share-dialog-note">分享图将根据当前预览生成</p>
      <div ref={previewViewportRef} className="account-share-preview">
        <div ref={previewContentRef} className="account-share-preview-content" style={{ transform: `scale(${previewScale})` }}>
          <div ref={sharePreviewRef} data-share-preview-canvas className="account-share-preview-canvas">
            <AccountPassport {...passportProps} staticPages frontPageRef={coverPageRef} backPageRef={permitPageRef} />
          </div>
        </div>
      </div>
      <footer className="account-share-dialog-footer">
        <button type="button" onClick={() => void exportImage("double")} disabled={Boolean(busy)}><Share2 size={16} />{busy === "double" ? "正在生成…" : "下载双页分享图"}</button>
        <button type="button" className="account-secondary" onClick={() => void exportImage("front")} disabled={Boolean(busy)}><Download size={15} />下载封面</button>
        <button type="button" className="account-secondary" onClick={() => void exportImage("back")} disabled={Boolean(busy)}><Download size={15} />下载信息页</button>
      </footer>
      {error && <p className="account-error account-share-dialog-error" role="alert">{error}</p>}
    </dialog>,
    document.body,
  );
}
