"use client";

import Image from "next/image";
import { type CSSProperties, useState } from "react";
import { MapPin, Users } from "lucide-react";
import type { JourneyEventArtwork } from "@/lib/journey-artworks";
import {
  extractEventSummaryParagraphs,
  formatChapterNumber,
} from "@/lib/journey-helpers";
import type { ResolvedTimelineEvent } from "@/lib/timeline-events";

type JourneySceneProps = {
  event: ResolvedTimelineEvent;
  chapterIndex: number;
  artwork: JourneyEventArtwork | null;
};

type SceneSnapshot = {
  event: ResolvedTimelineEvent;
  artwork: JourneyEventArtwork | null;
};

function formatDotDate(date: string, endDate?: string): string {
  const start = date.replaceAll("-", ".");
  if (endDate && endDate !== date) {
    return `${start} — ${endDate.replaceAll("-", ".")}`;
  }
  return start;
}

function SceneVisualLayer({
  snapshot,
  phase,
  isPrevious = false,
  onReady,
  onEntered,
}: {
  snapshot: SceneSnapshot;
  phase: "current" | "loading" | "entering" | "exiting";
  isPrevious?: boolean;
  onReady?: () => void;
  onEntered?: () => void;
}) {
  const { event, artwork } = snapshot;
  const [failedSrc, setFailedSrc] = useState<string>();
  const [failedPhoto, setFailedPhoto] = useState(false);
  const sceneImage = artwork?.sceneImage;
  const showArtwork = Boolean(sceneImage && sceneImage !== failedSrc);
  const showPhoto = Boolean(event.timelinePhoto && !failedPhoto);
  const textTheme = showArtwork ? (artwork?.textTheme ?? "dark") : "dark";
  const scrimMode = artwork?.scrim ?? "subtle";

  return (
    <div
      className={`journey-scene-canvas is-${phase} is-theme-${textTheme} is-scrim-${scrimMode}`}
      data-scene-event={event.id}
      data-scene-previous={isPrevious ? "" : undefined}
      aria-hidden={isPrevious || phase === "loading" ? true : undefined}
      onAnimationEnd={(animation) => {
        if (animation.target === animation.currentTarget && animation.animationName === "journey-scene-enter") {
          onEntered?.();
        }
      }}
    >
      {showArtwork && sceneImage ? (
        <>
          <div className="journey-scene-artwork-wrap">
            <Image
              src={sceneImage}
              alt={isPrevious ? "" : `${event.title}主题插画`}
              fill
              loading="eager"
              sizes="(max-width: 1023px) 100vw, 58vw"
              className="journey-scene-artwork-img"
              style={{
                "--scene-position": artwork?.objectPosition,
                "--scene-mobile-position": artwork?.mobileObjectPosition,
              } as CSSProperties}
              onLoad={onReady}
              onError={() => {
                setFailedSrc(sceneImage);
                if (!showPhoto) onReady?.();
              }}
            />
          </div>
          <div className="journey-scene-readability-scrim" aria-hidden="true" />
        </>
      ) : (
        <div className="journey-scene-fallback">
          {showPhoto ? (
            <div className="journey-scene-fallback-frame">
              <div className="journey-scene-fallback-photo">
                <Image
                  src={event.timelinePhoto}
                  alt={isPrevious ? "" : `${event.title}现场记录`}
                  fill
                  loading="eager"
                  sizes="(max-width: 1023px) 92vw, 44vw"
                  className="journey-scene-fallback-img"
                  style={{
                    "--scene-position": artwork?.objectPosition,
                    "--scene-mobile-position": artwork?.mobileObjectPosition,
                  } as CSSProperties}
                  onLoad={onReady}
                  onError={() => {
                    setFailedPhoto(true);
                    onReady?.();
                  }}
                />
              </div>
              <span className="journey-scene-fallback-caption">
                真实行程记录 · {formatDotDate(event.date, event.endDate)}
              </span>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}

export function JourneyScene({ event, chapterIndex, artwork }: JourneySceneProps) {
  const [settled, setSettled] = useState<SceneSnapshot>({ event, artwork });
  const [incoming, setIncoming] = useState({ eventId: event.id, ready: false });

  if (incoming.eventId !== event.id) {
    setIncoming({ eventId: event.id, ready: false });
  }

  const switching = settled.event.id !== event.id;
  const ready = incoming.ready || (!artwork?.sceneImage && !event.timelinePhoto);
  const current = { event, artwork };

  const chapterNo = formatChapterNumber(chapterIndex);
  const dotDate = formatDotDate(event.date, event.endDate);
  const eventYear = event.date.slice(0, 4);
  const summaryParagraphs = extractEventSummaryParagraphs(event.summary, event.title);
  const visibleTags = event.tags.filter((tag) => tag.trim() !== eventYear);
  const hasArtwork = Boolean(artwork?.sceneImage);
  const textTheme = artwork?.textTheme ?? "dark";
  const scrimMode = artwork?.scrim ?? "subtle";

  return (
    <section
      className={`journey-scene ${hasArtwork ? "has-artwork" : "is-fallback"} is-theme-${textTheme} is-scrim-${scrimMode}`}
      aria-label={`第 ${chapterNo} 幕：${event.title}`}
    >
      {/* 保留已就绪的底图，直到最新章节图像就绪并完成淡入。 */}
      {switching ? (
        <SceneVisualLayer
          key={settled.event.id}
          snapshot={settled}
          phase={ready ? "exiting" : "current"}
          isPrevious
        />
      ) : null}
      <SceneVisualLayer
        key={event.id}
        snapshot={current}
        phase={!switching ? "current" : ready ? "entering" : "loading"}
        onReady={switching ? () => setIncoming((pending) =>
          pending.eventId === event.id && !pending.ready ? { ...pending, ready: true } : pending
        ) : undefined}
        onEntered={switching ? () => setSettled(current) : undefined}
      />

      {/* 内容层：手绘水彩笔刷 CHAPTER 色块 + 手写大标题 + 草绿水彩笔触下划线 */}
      <div key={`heading-${event.id}`} className="journey-event-heading">
        <p className="journey-chapter-ribbon">
          <svg
            className="journey-chapter-brush-bg"
            viewBox="0 0 184 44"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <path
              d="M11 11 C46 5, 134 4, 173 9 C180 10, 183 18, 179 28 C176 35, 169 37, 158 37 C118 39, 44 41, 13 36 C4 35, 2 25, 5 17 C6 13, 8 12, 11 11 Z"
              fill="#e9a43d"
              opacity="0.94"
            />
            <path
              d="M16 15 C54 10, 132 9, 169 13 C174 14, 174 26, 167 31 C130 34, 52 35, 18 31 C11 30, 11 17, 16 15 Z"
              fill="#f1b451"
              opacity="0.65"
            />
          </svg>
          <span className="journey-chapter-ribbon-text">CHAPTER {chapterNo}</span>
        </p>

        <h2 className="journey-event-title">
          <span>{event.title}</span>
          <span className="journey-title-brush" aria-hidden="true" />
        </h2>

        <div className="journey-event-meta">
          <span className="journey-meta-item">
            <MapPin size={15} strokeWidth={2.2} aria-hidden="true" />
            <time dateTime={event.date}>{dotDate}</time>
            {event.location ? (
              <>
                <span className="journey-meta-dot" aria-hidden="true">·</span>
                <span>{event.location}</span>
              </>
            ) : null}
          </span>
          {event.participants.length ? (
            <span className="journey-meta-item is-participants">
              <Users size={14} strokeWidth={2} aria-hidden="true" />
              <span>{event.participants.join("、")}</span>
            </span>
          ) : null}
        </div>

        {summaryParagraphs.length ? (
          <div className="journey-event-lead">
            {summaryParagraphs.map((paragraph, index) => (
              <p key={index}>{paragraph}</p>
            ))}
          </div>
        ) : null}

        {visibleTags.length ? (
          <div className="journey-event-tags" aria-label="行程标签">
            {visibleTags.map((tag) => (
              <span key={tag} className="journey-event-tag">
                #{tag}
              </span>
            ))}
          </div>
        ) : null}
      </div>
    </section>
  );
}
