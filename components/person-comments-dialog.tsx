"use client";

import Image from "next/image";
import { useEffect, useRef } from "react";
import { PersonComments } from "@/components/person-comments";
import type { PersonSummary } from "@/lib/types";

type PersonCommentsDialogProps = {
  person: PersonSummary;
  onClose: () => void;
};

export function PersonCommentsDialog({ person, onClose }: PersonCommentsDialogProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const focusFrame = window.requestAnimationFrame(() => closeButtonRef.current?.focus());

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key !== "Tab") return;
      const focusable = Array.from(
        dialogRef.current?.querySelectorAll<HTMLElement>(
          'button:not([disabled]), a[href], input:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ) ?? [],
      );
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      window.cancelAnimationFrame(focusFrame);
      document.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = previousOverflow;
      previousFocus?.focus();
    };
  }, [onClose]);

  return (
    <div
      className="comments-dialog-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        className="comments-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={`comments-dialog-title-${person.id}`}
      >
        <button
          ref={closeButtonRef}
          className="comments-dialog-close"
          type="button"
          onClick={onClose}
          aria-label="关闭留言弹窗"
        >
          <span aria-hidden="true">×</span>
        </button>
        <header className="comments-dialog-heading">
          <div className="comments-dialog-photo">
            <Image
              src={person.coverImage ?? person.timelinePhoto}
              alt={`${person.name}的照片`}
              fill
              sizes="64px"
            />
          </div>
          <div>
            <small>GUEST COMMENTS</small>
            <h2 id={`comments-dialog-title-${person.id}`}>{person.name}的留言</h2>
          </div>
        </header>
        <PersonComments key={person.id} personId={person.id} personName={person.name} />
      </div>
    </div>
  );
}
