"use client";

import { JourneyThumbnail } from "@/components/journey/journey-thumbnail";
import { useEffect, useMemo, useRef } from "react";
import { createPortal } from "react-dom";
import { MapPin, X } from "lucide-react";
import type { JourneyArtworkMap } from "@/lib/journey-artworks";
import {
  formatChapterNumber,
  formatEventDateRange,
  groupEventsByYear,
} from "@/lib/journey-helpers";
import type { ResolvedTimelineEvent } from "@/lib/timeline-events";

type JourneyChapterDirectoryProps = {
  open: boolean;
  events: readonly ResolvedTimelineEvent[];
  artworks: JourneyArtworkMap;
  activeIndex: number;
  onSelectIndex: (index: number) => void;
  onClose: () => void;
};

export function JourneyChapterDirectory({
  open,
  events,
  artworks,
  activeIndex,
  onSelectIndex,
  onClose,
}: JourneyChapterDirectoryProps) {
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const yearGroups = useMemo(() => groupEventsByYear(events), [events]);

  useEffect(() => {
    if (!open) return;
    const previousFocus =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const frame = window.requestAnimationFrame(() => closeButtonRef.current?.focus());

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = previousOverflow;
      previousFocus?.focus();
    };
  }, [open, onClose]);

  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <div
      className="journey-directory-backdrop"
      data-niu-brand="v1"
      data-niu-journey="v1"
      role="dialog"
      aria-modal="true"
      aria-labelledby="journey-directory-title"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="journey-directory-drawer">
        <header className="journey-directory-head">
          <div>
            <p className="journey-directory-kicker">CHAPTER DIRECTORY</p>
            <h2 id="journey-directory-title">全部户外章节（共 {events.length} 幕）</h2>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            className="journey-directory-close"
            onClick={onClose}
            aria-label="关闭章节目录"
          >
            <X size={18} strokeWidth={2.2} aria-hidden="true" />
          </button>
        </header>

        <div className="journey-directory-body">
          {yearGroups.map((group) => (
            <section key={group.year} className="journey-directory-group">
              <h3 className="journey-directory-year">
                <span>{group.year}</span>
                <small>{group.items.length} 幕</small>
              </h3>
              <ol className="journey-directory-list">
                {group.items.map(({ event, index }) => {
                  const isActive = index === activeIndex;
                  const chapterNo = formatChapterNumber(index);
                  const artwork = artworks[event.id];

                  return (
                    <li key={event.id}>
                      <button
                        type="button"
                        className={`journey-directory-item${isActive ? " is-active" : ""}`}
                        aria-current={isActive ? "true" : undefined}
                        onClick={() => {
                          onSelectIndex(index);
                          onClose();
                        }}
                        data-journey-dir-id={event.id}
                      >
                        <span className="journey-directory-thumb">
                          <JourneyThumbnail artwork={artwork} photo={event.timelinePhoto} sizes="76px" fallback={<span>{chapterNo}</span>} />
                        </span>
                        <span className="journey-directory-info">
                          <span className="journey-directory-meta">
                            <span className="journey-directory-no">第 {chapterNo} 幕</span>
                            <span>{formatEventDateRange(event.date, event.endDate)}</span>
                          </span>
                          <strong>{event.title}</strong>
                          {event.location ? (
                            <span className="journey-directory-loc">
                              <MapPin size={12} strokeWidth={2} aria-hidden="true" />
                              <span>{event.location}</span>
                            </span>
                          ) : null}
                        </span>
                        {isActive ? (
                          <span className="journey-directory-current">当前</span>
                        ) : null}
                      </button>
                    </li>
                  );
                })}
              </ol>
            </section>
          ))}
        </div>
      </div>
    </div>,
    document.body,
  );
}
