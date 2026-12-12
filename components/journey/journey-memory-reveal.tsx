"use client";

import { useEffect, useRef, useState } from "react";
import styles from "./journey-memory-reveal.module.css";

type Props = {
  imageA: string;
  imageB: string;
  caption?: string;
  meta?: string;
  duration?: number;
  label?: string;
};

function cover(ctx: CanvasRenderingContext2D, img: HTMLImageElement, w: number, h: number) {
  const s = Math.max(w / img.naturalWidth, h / img.naturalHeight);
  const iw = img.naturalWidth * s, ih = img.naturalHeight * s;
  ctx.drawImage(img, (w - iw) / 2, (h - ih) / 2, iw, ih);
}

function load(src: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

export function JourneyMemoryReveal({ imageA, imageB, caption, meta, duration = 1200, label = "旅途纪念 CG" }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const trigger = useRef<(x: number, y: number) => void>(() => {});
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [seen, setSeen] = useState(false);
  const [target, setTarget] = useState(0);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const base = document.createElement("canvas");
    const mask = document.createElement("canvas");
    const b = base.getContext("2d")!;
    const m = mask.getContext("2d")!;
    let disposed = false, raf = 0, index = 0;
    let images: HTMLImageElement[] | undefined;
    let active: { x: number; y: number; start: number } | undefined;
    const stop = () => { cancelAnimationFrame(raf); raf = 0; };
    const finish = () => {
      stop(); active = undefined;
      if (images) { ctx.clearRect(0, 0, canvas.width, canvas.height); cover(ctx, images[index], canvas.width, canvas.height); }
    };
    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      const w = Math.max(1, Math.round(rect.width * dpr));
      const h = Math.max(1, Math.round(rect.height * dpr));
      if (canvas.width === w && canvas.height === h) return;
      const old = document.createElement("canvas");
      old.width = canvas.width; old.height = canvas.height;
      old.getContext("2d")!.drawImage(canvas, 0, 0);
      const oldBase = document.createElement("canvas");
      oldBase.width = base.width; oldBase.height = base.height;
      oldBase.getContext("2d")!.drawImage(base, 0, 0);
      canvas.width = base.width = mask.width = w;
      canvas.height = base.height = mask.height = h;
      if (active) {
        ctx.drawImage(old, 0, 0, w, h);
        b.drawImage(oldBase, 0, 0, w, h);
      } else finish();
    };
    const paint = (now: number) => {
      if (!active || !images || disposed) return;
      const w = canvas.width, h = canvas.height;
      const x = active.x * w, y = active.y * h;
      const t = Math.min(1, Math.max(0, (now - active.start) / Math.max(1, duration)));
      if (t >= 1) { finish(); return; }
      const reach = Math.max(Math.hypot(x,y), Math.hypot(w-x,y), Math.hypot(x,h-y), Math.hypot(w-x,h-y));
      const radius = reach * 1.32 * (1 - (1-t)**4);
      const feather = Math.min(radius * .45, Math.min(w,h) * .045);
      const path = (r: number) => {
        m.beginPath();
        for (let i=0; i<=128; i++) {
          const a = i / 128 * Math.PI * 2;
          const q = r * (1 + .075*Math.sin(5*a+.7) + .045*Math.sin(9*a+1.2) + .025*Math.cos(13*a));
          const px = x + q*Math.cos(a), py = y + q*Math.sin(a);
          if (i===0) m.moveTo(px,py); else m.lineTo(px,py);
        }
        m.closePath();
      };
      m.clearRect(0,0,w,h);
      m.fillStyle = "#fff";
      // Nested translucent organic contours approximate a feathered pigment edge.
      for (let i=0; i<16; i++) {
        m.globalAlpha = i===15 ? 1 : .13;
        path(Math.max(0, radius - feather*i/15));
        m.fill();
      }
      m.globalAlpha = 1;
      m.globalCompositeOperation = "source-in";
      cover(m, images[index], w,h);
      m.globalCompositeOperation = "source-over";
      ctx.clearRect(0,0,w,h);
      ctx.drawImage(base,0,0);
      ctx.drawImage(mask,0,0);
      // Subtle wet edge, fading out before the static final frame.
      const glow = ctx.createRadialGradient(x,y,Math.max(0,radius-feather),x,y,Math.max(.01,radius+feather));
      glow.addColorStop(0,"rgba(246,210,153,0)");
      glow.addColorStop(.5,"rgba(246,210,153," + (.055*Math.sin(Math.PI*t)) + ")");
      glow.addColorStop(1,"rgba(246,210,153,0)");
      ctx.fillStyle = glow; ctx.fillRect(0,0,w,h);
      raf = requestAnimationFrame(paint);
    };
    trigger.current = (x,y) => {
      if (!images || disposed) return;
      stop();
      b.clearRect(0,0,base.width,base.height);
      b.drawImage(canvas,0,0);
      index = 1-index;
      setTarget(index); setSeen(true);
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches || duration <= 0) { finish(); return; }
      active = {x,y,start:performance.now()};
      raf = requestAnimationFrame(paint);
    };
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    window.addEventListener("resize",resize);
    resize();
    Promise.all([load(imageA),load(imageB)]).then(result => {
      if (disposed) return;
      images = result; finish(); setTarget(0); setStatus("ready");
    }).catch(() => { if (!disposed) setStatus("error"); });
    return () => {
      disposed = true; stop(); observer.disconnect();
      window.removeEventListener("resize",resize);
      trigger.current = () => {};
    };
  }, [imageA,imageB,duration]);

  return (
    <figure className={styles.card}>
      <button type="button" className={styles.picture} disabled={status !== "ready"}
        aria-label={label + "，切换至" + (target === 0 ? "揭示层" : "表层")}
        onClick={event => {
          const r = event.currentTarget.getBoundingClientRect();
          trigger.current(event.detail === 0 ? .5 : (event.clientX-r.left)/r.width,
            event.detail === 0 ? .5 : (event.clientY-r.top)/r.height);
        }}>
        <canvas ref={canvasRef} className={styles.canvas} aria-hidden="true" />
        {status === "loading" && <span className={styles.message}>正在整理回忆…</span>}
        {status === "error" && <span className={styles.message}>回忆图片暂时无法加载</span>}
        <span className={styles.hint} data-hidden={seen || status !== "ready"}>轻点画面切换回忆</span>
      </button>
      {(caption || meta) && <figcaption className={styles.caption}>
        {caption && <span>{caption}</span>}{meta && <small>{meta}</small>}
      </figcaption>}
    </figure>
  );
}
