"use client";

import Image from "next/image";
import { useEffect, useMemo, useRef } from "react";
import { createPortal } from "react-dom";
import { EventComments } from "@/components/person-comments";
import { EventRatingWidget } from "@/components/rating-widget";
import { ArrowUpRightIcon, PlayIcon } from "@/components/icons";
import { formatDate } from "@/lib/format";
import type { ResolvedTimelineEvent } from "@/lib/timeline-events";
import { JourneyAmbientScene } from "@/components/journey/journey-ambient-scene";

export function TimelineEventModal({
  event,
  onClose,
  journeyArtwork = false,
}: {
  event: ResolvedTimelineEvent;
  onClose: () => void;
  journeyArtwork?: boolean;
}) {
  const modalRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const sortedVideos = useMemo(() => [...event.videos].sort((a, b) => a.date.localeCompare(b.date)), [event.videos]);
  const dateLabel = event.endDate && event.endDate !== event.date
    ? `${formatDate(event.date)} — ${formatDate(event.endDate)}`
    : formatDate(event.date);
  // 简介按换行拆段：每个非空段落独立成 <p>，连续空行折叠，不改动原始文本。
  const summaryParagraphs = useMemo(
    () => event.summary.split(/\r?\n/).map((paragraph) => paragraph.trim()).filter(Boolean),
    [event.summary],
  );
  const journeyFocus = event.journeyFocus ?? { desktop: "50% 50%", mobile: "50% 50%", thumbnail: "50% 50%" };
  const journeyImage = event.journeyArtwork || event.timelinePhoto;

  useEffect(() => {
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const frame = window.requestAnimationFrame(() => closeButtonRef.current?.focus());
    const handleKeyDown = (keyboardEvent: KeyboardEvent) => {
      if (keyboardEvent.key === "Escape") {
        keyboardEvent.preventDefault();
        onClose();
        return;
      }
      if (keyboardEvent.key !== "Tab") return;
      const focusable = Array.from(modalRef.current?.querySelectorAll<HTMLElement>(
        'button:not([disabled]), a[href], textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ) ?? []);
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (keyboardEvent.shiftKey && document.activeElement === first) {
        keyboardEvent.preventDefault();
        last.focus();
      } else if (!keyboardEvent.shiftKey && document.activeElement === last) {
        keyboardEvent.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = previousOverflow;
      previousFocus?.focus();
    };
  }, [onClose]);

  if (typeof document === "undefined") return null;

  return createPortal(
    // portal 挂在 body 上，不在 SiteShell 的 [data-niu-brand] 作用域内；
    // 这里显式补上品牌作用域，弹窗才能复用共享材质与 --home-* tokens。
    <div
      className={`person-modal-backdrop${journeyArtwork ? " event-modal-journey" : ""}`}
      data-niu-brand="v1"
      data-niu-journey={journeyArtwork ? "v1" : undefined}
      onMouseDown={(mouseEvent) => {
      if (mouseEvent.target === mouseEvent.currentTarget) onClose();
    }}>
      <div ref={modalRef} className="person-modal event-modal" role="dialog" aria-modal="true" aria-labelledby={`event-title-${event.id}`}>
        <div className="person-modal-shell">
          <button ref={closeButtonRef} className="person-modal-close" type="button" onClick={onClose} aria-label="关闭弹窗">
            <span aria-hidden="true">×</span>
          </button>
          <div className="person-modal-grid">
            <section className="person-modal-profile">
              <JourneyAmbientScene preset={event.ambientPreset} intensity={event.ambientIntensity}>
                <div
                  className="person-modal-photo"
                  style={{
                    "--journey-focus-desktop": journeyFocus.desktop,
                    "--journey-focus-mobile": journeyFocus.mobile,
                  } as React.CSSProperties}
                >
                  <Image
                    src={journeyArtwork ? journeyImage : event.timelinePhoto}
                    alt={`${event.title}${journeyArtwork && event.journeyArtwork ? "Journey 插画" : "现场照片"}`}
                    fill
                    sizes="(max-width: 760px) 88vw, 430px"
                  />
                </div>
              </JourneyAmbientScene>
              <p className="person-modal-kicker">行程记录 · {dateLabel}</p>
              <h2 id={`event-title-${event.id}`}>{event.title}</h2>
              {event.location ? <p className="event-modal-location">地点 · {event.location}</p> : null}
              {event.participants.length ? <p className="event-modal-participants">同行 · {event.participants.join("、")}</p> : null}
              <EventRatingWidget key={`rating-${event.id}`} eventId={event.id} eventTitle={event.title} />
              <div className="event-modal-summary">
                {summaryParagraphs.map((paragraph, index) => (
                  <p key={index}>{paragraph}</p>
                ))}
              </div>
              <div className="card-tags large">{event.tags.map((tag) => <span key={tag}>{tag}</span>)}</div>
              {event.sources.length ? (
                <div className="event-modal-sources">
                  <strong>资料来源</strong>
                  {event.sources.map((source, index) => source.url ? (
                    <a key={`${source.label}-${index}`} href={source.url} target="_blank" rel="noopener noreferrer">{source.label}<ArrowUpRightIcon /></a>
                  ) : <span key={`${source.label}-${index}`}>{source.label}</span>)}
                </div>
              ) : null}
              <EventComments key={event.id} eventId={event.id} eventTitle={event.title} />
            </section>
            <section className="person-modal-videos" aria-labelledby={`event-videos-${event.id}`}>
              <header className="person-modal-video-heading"><div><h3 id={`event-videos-${event.id}`}>这次行程的影像</h3></div></header>
              {sortedVideos.length ? (
                <ol className="person-modal-video-list">
                  {sortedVideos.map((video, index) => (
                    <li key={video.id}>
                      <div className="person-modal-video-cover">
                        {video.coverImage ? <Image src={video.coverImage} alt={`${video.title}封面`} fill sizes="120px" /> : <span>{String(index + 1).padStart(2, "0")}</span>}
                      </div>
                      <div>
                        <p className="person-modal-video-date">{formatDate(video.date)}{video.sourceLabel ? ` · ${video.sourceLabel}` : ""}</p>
                        <h4>{video.title}</h4>
                        {video.description ? <p>{video.description}</p> : null}
                        <a href={video.bilibiliUrl} target="_blank" rel="noopener noreferrer"><PlayIcon /><span>去 B 站考古</span><ArrowUpRightIcon /></a>
                      </div>
                    </li>
                  ))}
                </ol>
              ) : <div className="person-modal-empty">这次行程的影像仍在整理中。</div>}
            </section>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
