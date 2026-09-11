"use client";

import Image from "next/image";
import { useEffect, useMemo, useRef } from "react";
import { createPortal } from "react-dom";
import { ArrowUpRightIcon, PlayIcon } from "@/components/icons";
import { PersonComments } from "@/components/person-comments";
import { RatingWidget } from "@/components/rating-widget";
import { SocialLinks } from "@/components/social-links";
import { copy } from "@/lib/copy";
import { formatDate } from "@/lib/format";
import type { ResolvedPerson } from "@/lib/types";
import { useWebviewOverlay } from "@/lib/use-webview-overlay";

type PersonModalProps = {
  person: ResolvedPerson;
  onClose: () => void;
};

export function PersonModal({ person, onClose }: PersonModalProps) {
  const modalRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const sortedVideos = useMemo(
    () => [...person.videos].sort((a, b) => a.date.localeCompare(b.date)),
    [person.videos],
  );

  // The modal only mounts while it is open, so it always registers as open.
  useWebviewOverlay(true, onClose);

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
        modalRef.current?.querySelectorAll<HTMLElement>(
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

  if (typeof document === "undefined") return null;

  return createPortal(
    <div
      className="person-modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={modalRef}
        className="person-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby={`person-modal-title-${person.id}`}
      >
        <div className="person-modal-shell">
          <button ref={closeButtonRef} className="person-modal-close" type="button" onClick={onClose} aria-label="关闭弹窗">
            <span aria-hidden="true">×</span>
          </button>

          <div className="person-modal-grid">
            <section className="person-modal-profile" aria-labelledby={`person-modal-title-${person.id}`}>
            <div className="person-modal-photo">
              <Image
                src={person.coverImage ?? person.timelinePhoto}
                alt={`${person.name}${copy.accessibility.photoAltSuffix}`}
                fill
                sizes="(max-width: 760px) 88vw, 430px"
              />
            </div>

            <p className="person-modal-kicker">{copy.person.factFirstSeen} · {formatDate(person.firstSeen)}</p>
            <h2 id={`person-modal-title-${person.id}`}>{person.name}</h2>
            {person.aliases.length ? <p className="person-modal-aliases">{copy.person.aliasesPrefix}：{person.aliases.join("、")}</p> : null}
            <RatingWidget personId={person.id} personName={person.name} />
            <PersonComments key={person.id} personId={person.id} personName={person.name} />
            <p className="person-modal-summary">{person.summary}</p>
            <SocialLinks links={person.socialLinks} />
            <div className="card-tags large">
              {person.tags.map((tag) => <span key={tag}>{tag}</span>)}
            </div>
            </section>

            <section className="person-modal-videos" aria-labelledby={`person-modal-videos-${person.id}`}>
            <header className="person-modal-video-heading">
              <div>
                <h3 id={`person-modal-videos-${person.id}`}>{copy.person.modalVideosTitle}</h3>
              </div>
            </header>

            {sortedVideos.length ? (
              <ol className="person-modal-video-list">
                {sortedVideos.map((video, index) => (
                  <li key={video.id}>
                    <div className="person-modal-video-cover">
                      {video.coverImage ? (
                        <Image src={video.coverImage} alt={`${video.title}封面`} fill sizes="120px" />
                      ) : <span>{(index + 1).toString().padStart(2, "0")}</span>}
                    </div>
                    <div>
                      <p className="person-modal-video-date">
                        {formatDate(video.date)}{video.sourceLabel ? ` · ${video.sourceLabel}` : ""}
                      </p>
                      <h4>{video.title}</h4>
                      <a href={video.bilibiliUrl} target="_blank" rel="noopener noreferrer">
                        <PlayIcon />
                        <span>{copy.person.bilibiliButton}</span>
                        <ArrowUpRightIcon />
                      </a>
                    </div>
                  </li>
                ))}
              </ol>
            ) : <div className="person-modal-empty">{copy.person.videosPending}</div>}
            </section>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
