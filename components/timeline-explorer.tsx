"use client";

import Image from "next/image";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ArrowUpRightIcon } from "@/components/icons";
import { TimelineEventModal } from "@/components/timeline-event-modal";
import type { ResolvedTimelineEvent } from "@/lib/timeline-events";
import { copy } from "@/lib/copy";

type TimelinePoint = {
  x: number;
  y: number;
};

const TOP_PADDING = 190;
const ROW_GAP = 390;
const TIMELINE_JOIN_OVERLAP = 8;

function buildPoints(count: number): TimelinePoint[] {
  return Array.from({ length: count }, (_, index) => ({
    x: 500 + 270 * Math.sin(index * 1.45 - 1.02),
    y: TOP_PADDING + index * ROW_GAP,
  }));
}

function buildPath(points: TimelinePoint[]) {
  if (!points.length) return "";
  if (points.length === 1) {
    const point = points[0];
    return `M ${point.x} ${TIMELINE_JOIN_OVERLAP} C ${point.x} ${point.y * .42}, ${point.x} ${point.y * .72}, ${point.x} ${point.y} C ${point.x - 60} ${point.y + 35}, ${point.x + 60} ${point.y + 35}, ${point.x + 150} ${point.y}`;
  }

  return points.reduce((path, point, index) => {
    if (index === 0) return `M ${point.x} ${TIMELINE_JOIN_OVERLAP} C ${point.x} ${point.y * .42}, ${point.x} ${point.y * .72}, ${point.x} ${point.y}`;
    const previous = points[index - 1];
    const middleY = (previous.y + point.y) / 2;
    return `${path} C ${previous.x} ${middleY}, ${point.x} ${middleY}, ${point.x} ${point.y}`;
  }, "");
}

export function TimelineExplorer({ events, journeyArtwork = false }: { events: ResolvedTimelineEvent[]; journeyArtwork?: boolean }) {
  const [selectedEvent, setSelectedEvent] = useState<ResolvedTimelineEvent | null>(null);
  const closeEventModal = useCallback(() => setSelectedEvent(null), []);
  const stageRef = useRef<HTMLDivElement>(null);
  const searchParams = useSearchParams();
  const targetEventId = searchParams.get("event");

  const points = useMemo(() => buildPoints(events.length), [events.length]);
  const path = useMemo(() => buildPath(points), [points]);
  const stageHeight = events.length ? TOP_PADDING * 2 + (events.length - 1) * ROW_GAP : 400;

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const cards = Array.from(stage.querySelectorAll<HTMLElement>("[data-timeline-card]"));
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    if (reduceMotion) return;

    // 直接在节点上加 class：避免每张卡片进入视口时触发整棵 16 节点列表的 re-render。
    // 视觉与过渡完全由 CSS 驱动，与原先的 state 版本保持一致。
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) entry.target.classList.add("is-visible");
        });
      },
      { rootMargin: "0px 0px -12%", threshold: 0.18 },
    );
    cards.forEach((card) => observer.observe(card));
    return () => observer.disconnect();
  }, [events]);

  useEffect(() => {
    if (!targetEventId || !stageRef.current) return;
    if (!events.some((event) => event.id === targetEventId)) return;
    const target = stageRef.current.querySelector<HTMLElement>(
      `[data-timeline-card="${CSS.escape(targetEventId)}"]`,
    );
    if (!target) return;

    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    target.classList.add("is-visible", "is-highlighted");
    target.dataset.timelineHighlighted = "true";

    const scrollFrame = window.requestAnimationFrame(() => {
      target.scrollIntoView({
        behavior: reduceMotion ? "auto" : "smooth",
        block: "center",
      });
    });

    const clearTimer = window.setTimeout(() => {
      target.classList.remove("is-highlighted");
      delete target.dataset.timelineHighlighted;
    }, 2400);

    return () => {
      window.cancelAnimationFrame(scrollFrame);
      window.clearTimeout(clearTimer);
      target.classList.remove("is-highlighted");
      delete target.dataset.timelineHighlighted;
    };
  }, [events, targetEventId]);

  return (
    <section id="timeline-title" className="timeline-section" aria-label={copy.timeline.title}>
      {events.length ? (
        <div ref={stageRef} className="timeline-stage" style={{ height: stageHeight }}>
          <svg className="timeline-line" viewBox={`0 0 1000 ${stageHeight}`} preserveAspectRatio="none" aria-hidden="true">
            <defs>
              <mask id="timeline-future-mask" maskUnits="userSpaceOnUse" x="0" y="0" width="1000" height={stageHeight}>
                <rect x="0" y="0" width="1000" height={stageHeight} fill="white" />
                <path className="timeline-future-cutout" d={path} fill="none" />
              </mask>
            </defs>
            <path className="timeline-line-future" d={path} mask="url(#timeline-future-mask)" />
            <path data-journey-segment data-journey-order="2" className="timeline-line-progress" d={path} pathLength="1" />
          </svg>

          {events.map((event, index) => {
            const point = points[index];
            const year = event.date.slice(0, 4);
            const showYear = index === 0 || events[index - 1].date.slice(0, 4) !== year;
            const image = journeyArtwork
              ? event.journeyThumbnail || event.journeyArtwork || event.timelinePhoto
              : event.timelinePhoto;
            const focus = event.journeyFocus?.thumbnail || "50% 50%";
            return (
              <div key={event.id}>
                {showYear ? (
                  <span
                    className="timeline-year"
                    style={{ left: point.x > 500 ? "8%" : "81%", top: point.y - 105 }}
                  >
                    {year}
                  </span>
                ) : null}
                <article
                  data-timeline-card={event.id}
                  className="timeline-node"
                  style={{ left: `${point.x / 10}%`, top: point.y }}
                >
                  <button
                    type="button"
                    className="polaroid"
                    onClick={() => setSelectedEvent(event)}
                    aria-haspopup="dialog"
                    style={{ "--card-tilt": `${index % 2 ? 1.8 : -1.8}deg` } as React.CSSProperties}
                  >
                    <span className="pin" aria-hidden="true" />
                    <span className="polaroid-photo">
                      <Image
                        src={image}
                        alt={`${event.title}${journeyArtwork && event.journeyArtwork ? "Journey 插画" : copy.accessibility.photoAltSuffix}`}
                        fill
                        priority={index < 2}
                        sizes="(max-width: 760px) 78vw, 310px"
                        style={journeyArtwork ? { objectPosition: focus } : undefined}
                      />
                    </span>
                    <span className="polaroid-caption">
                      <span>
                        <strong>{event.title}</strong>
                        <small>{event.date.replaceAll("-", ".")}</small>
                      </span>
                      <ArrowUpRightIcon />
                    </span>
                  </button>
                </article>
              </div>
            );
          })}
          <p className="timeline-continues">{copy.timeline.continues}</p>
        </div>
      ) : (
        <div className="empty-state">
          <p>{copy.timeline.emptyDescription}</p>
        </div>
      )}
      {selectedEvent ? <TimelineEventModal event={selectedEvent} onClose={closeEventModal} journeyArtwork={journeyArtwork} /> : null}
    </section>
  );
}
