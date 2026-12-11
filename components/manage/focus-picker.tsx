"use client";

import Image from "next/image";
import { useRef } from "react";

function parseFocus(value: string) {
  const match = value.match(/^(0|[1-9]\d?|100)% (0|[1-9]\d?|100)%$/);
  return match ? { x: Number(match[1]), y: Number(match[2]) } : { x: 50, y: 50 };
}

export function FocusPicker({
  label,
  src,
  value,
  aspect,
  onChange,
}: {
  label: string;
  src: string;
  value: string;
  aspect: "desktop" | "mobile" | "thumbnail";
  onChange: (value: string) => void;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  const focus = parseFocus(value);
  const setFromPointer = (clientX: number, clientY: number) => {
    const rect = ref.current?.getBoundingClientRect();
    if (!rect) return;
    const x = Math.max(0, Math.min(100, Math.round(((clientX - rect.left) / rect.width) * 100)));
    const y = Math.max(0, Math.min(100, Math.round(((clientY - rect.top) / rect.height) * 100)));
    onChange(`${x}% ${y}%`);
  };

  return (
    <section className={`manage-focus-picker is-${aspect}`}>
      <header><strong>{label}</strong><span>{value || "50% 50%"}</span></header>
      <button
        ref={ref}
        type="button"
        className="manage-focus-stage"
        aria-label={`${label}：点击图片设置焦点`}
        onClick={(event) => setFromPointer(event.clientX, event.clientY)}
        onKeyDown={(event) => {
          const step = event.shiftKey ? 10 : 2;
          if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) return;
          event.preventDefault();
          const next = { ...focus };
          if (event.key === "ArrowLeft") next.x = Math.max(0, next.x - step);
          if (event.key === "ArrowRight") next.x = Math.min(100, next.x + step);
          if (event.key === "ArrowUp") next.y = Math.max(0, next.y - step);
          if (event.key === "ArrowDown") next.y = Math.min(100, next.y + step);
          onChange(`${next.x}% ${next.y}%`);
        }}
      >
        {src ? <Image src={src} alt="" fill sizes="(max-width: 760px) 80vw, 260px" unoptimized style={{ objectFit: "cover", objectPosition: value || "50% 50%" }} /> : <span>选择图片后可调整焦点</span>}
        <i style={{ left: `${focus.x}%`, top: `${focus.y}%` }} aria-hidden="true" />
      </button>
      <small>点击画面或使用方向键调整；Shift + 方向键每次移动 10%。</small>
    </section>
  );
}
