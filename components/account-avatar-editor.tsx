"use client";

import { createPortal } from "react-dom";
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { Camera, ImagePlus, Minus, Plus, X } from "lucide-react";

const OUTPUT_EDGE = 512;
const MAX_FILE_SIZE = 5 * 1024 * 1024;
const acceptedTypes = new Set(["image/jpeg", "image/png", "image/webp", "image/avif"]);

type SourceImage = { image: HTMLImageElement; url: string; name: string };
type Point = { x: number; y: number };

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function cropMetrics(source: SourceImage, zoom: number, offset: Point) {
  const scale = Math.max(OUTPUT_EDGE / source.image.naturalWidth, OUTPUT_EDGE / source.image.naturalHeight) * zoom;
  const width = source.image.naturalWidth * scale;
  const height = source.image.naturalHeight * scale;
  const maxX = Math.max(0, (width - OUTPUT_EDGE) / 2);
  const maxY = Math.max(0, (height - OUTPUT_EDGE) / 2);
  return { width, height, offset: { x: clamp(offset.x, -maxX, maxX), y: clamp(offset.y, -maxY, maxY) } };
}

function canvasBlob(canvas: HTMLCanvasElement) {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("头像裁剪失败。")), "image/webp", .88);
  });
}

export function AccountAvatarEditor({ onClose, onSaved }: { onClose: () => void; onSaved: (avatarUrl: string) => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const dragRef = useRef<{ pointerId: number; x: number; y: number } | null>(null);
  const [source, setSource] = useState<SourceImage | null>(null);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState<Point>({ x: 0, y: 0 });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const dialog = dialogRef.current;
    dialog?.showModal();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { dialog?.close(); document.body.style.overflow = previousOverflow; };
  }, []);

  useEffect(() => () => { if (source) URL.revokeObjectURL(source.url); }, [source]);

  useEffect(() => {
    if (!source || !canvasRef.current) return;
    const canvas = canvasRef.current;
    const context = canvas.getContext("2d");
    if (!context) return;
    const metrics = cropMetrics(source, zoom, offset);
    context.clearRect(0, 0, OUTPUT_EDGE, OUTPUT_EDGE);
    context.fillStyle = "#f3eadc";
    context.fillRect(0, 0, OUTPUT_EDGE, OUTPUT_EDGE);
    context.drawImage(
      source.image,
      (OUTPUT_EDGE - metrics.width) / 2 + metrics.offset.x,
      (OUTPUT_EDGE - metrics.height) / 2 + metrics.offset.y,
      metrics.width,
      metrics.height,
    );
  }, [source, zoom, offset]);

  async function choose(file?: File) {
    if (!file) return;
    setError("");
    if (!acceptedTypes.has(file.type)) return setError("只支持 JPG、PNG、WebP 或 AVIF 图片。");
    if (!file.size || file.size > MAX_FILE_SIZE) return setError("头像图片不能超过 5MB。");
    const url = URL.createObjectURL(file);
    try {
      const image = new window.Image();
      image.src = url;
      await image.decode();
      if (image.naturalWidth < 64 || image.naturalHeight < 64) throw new Error("头像图片至少需要 64×64 像素。");
      setSource({ image, url, name: file.name });
      setZoom(1);
      setOffset({ x: 0, y: 0 });
    } catch (loadError) {
      URL.revokeObjectURL(url);
      setError(loadError instanceof Error ? loadError.message : "无法读取这张图片。");
    }
  }

  function pointerDown(event: ReactPointerEvent<HTMLCanvasElement>) {
    if (!source) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY };
  }

  function pointerMove(event: ReactPointerEvent<HTMLCanvasElement>) {
    const drag = dragRef.current;
    if (!source || !drag || drag.pointerId !== event.pointerId) return;
    const ratio = OUTPUT_EDGE / event.currentTarget.getBoundingClientRect().width;
    const next = { x: offset.x + (event.clientX - drag.x) * ratio, y: offset.y + (event.clientY - drag.y) * ratio };
    setOffset(cropMetrics(source, zoom, next).offset);
    dragRef.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY };
  }

  async function upload() {
    if (!source || !canvasRef.current || busy) return;
    setBusy(true);
    setError("");
    try {
      const blob = await canvasBlob(canvasRef.current);
      const formData = new FormData();
      formData.set("file", new File([blob], "avatar.webp", { type: blob.type || "image/webp" }));
      const response = await fetch("/api/account/avatar", { method: "POST", body: formData });
      const result = await response.json() as { avatarUrl?: string; error?: string };
      if (!response.ok || !result.avatarUrl) throw new Error(result.error || "头像上传失败。");
      onSaved(result.avatarUrl);
    } catch (uploadError) {
      setError(uploadError instanceof Error ? uploadError.message : "头像上传失败。");
      setBusy(false);
    }
  }

  return createPortal(
    <dialog ref={dialogRef} className="account-dialog account-avatar-dialog" data-niu-brand="v1" aria-labelledby="account-avatar-dialog-title" onCancel={(event) => { event.preventDefault(); if (!busy) onClose(); }}>
      <header><h2 id="account-avatar-dialog-title">更换头像</h2><button type="button" className="account-icon" aria-label="关闭" disabled={busy} onClick={onClose}><X size={20} /></button></header>
      <div className="account-avatar-editor">
        {source ? <>
          <div className="account-avatar-crop"><canvas ref={canvasRef} width={OUTPUT_EDGE} height={OUTPUT_EDGE} aria-label="头像裁剪预览" onPointerDown={pointerDown} onPointerMove={pointerMove} onPointerUp={() => { dragRef.current = null; }} onPointerCancel={() => { dragRef.current = null; }} /></div>
          <p className="account-avatar-help">拖动图片调整位置，使用滑块缩放。</p>
          <label className="account-avatar-zoom"><Minus size={16} aria-hidden="true" /><span className="sr-only">头像缩放</span><input type="range" min="1" max="3" step="0.01" value={zoom} onChange={(event) => setZoom(Number(event.target.value))} /><Plus size={16} aria-hidden="true" /></label>
        </> : <div className="account-avatar-empty"><Camera size={36} aria-hidden="true" /><strong>选择一张头像图片</strong><span>支持 JPG、PNG、WebP、AVIF，最大 5MB</span></div>}
        <div className="account-avatar-editor-actions">
          <label className="account-avatar-file"><ImagePlus size={17} aria-hidden="true" />{source ? "重新选择" : "选择图片"}<input type="file" accept="image/jpeg,image/png,image/webp,image/avif" disabled={busy} onChange={(event) => { void choose(event.target.files?.[0]); event.currentTarget.value = ""; }} /></label>
          {source ? <button type="button" disabled={busy} onClick={() => void upload()}>{busy ? "正在保存…" : "保存头像"}</button> : null}
        </div>
        {error ? <p className="account-error" role="alert">{error}</p> : null}
      </div>
    </dialog>,
    document.body,
  );
}
