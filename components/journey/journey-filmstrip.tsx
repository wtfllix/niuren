"use client";

import { JourneyThumbnail } from "@/components/journey/journey-thumbnail";
import { useEffect, useRef } from "react";
import { MoreHorizontal } from "lucide-react";
import type { JourneyArtworkMap } from "@/lib/journey-artworks";
import { formatChapterNumber } from "@/lib/journey-helpers";
import type { ResolvedTimelineEvent } from "@/lib/timeline-events";

type JourneyFilmstripProps = {
  events: readonly ResolvedTimelineEvent[];
  artworks: JourneyArtworkMap;
  activeIndex: number;
  onSelectIndex: (index: number) => void;
  onOpenDirectory: () => void;
};

export function JourneyFilmstrip({
  events,
  artworks,
  activeIndex,
  onSelectIndex,
  onOpenDirectory,
}: JourneyFilmstripProps) {
  const railRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const hasMountedRef = useRef(false);

  useEffect(() => {
    const target = itemRefs.current[activeIndex];
    const rail = railRef.current;
    if (!target || !rail) return;
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const behavior: ScrollBehavior = !hasMountedRef.current || reduceMotion ? "auto" : "smooth";
    hasMountedRef.current = true;
    const railRect = rail.getBoundingClientRect();
    const itemRect = target.getBoundingClientRect();
    rail.scrollTo({
      left: rail.scrollLeft + itemRect.left - railRect.left - (rail.clientWidth - itemRect.width) / 2,
      behavior,
    });
  }, [activeIndex]);

  return (
    <nav className="journey-filmstrip" aria-label="章节胶片导航">
      <div ref={railRef} className="journey-filmstrip-rail" role="list">
        {events.map((event, index) => {
          const isActive = index === activeIndex;
          const chapterNo = formatChapterNumber(index);
          const artwork = artworks[event.id];

          return (
            <div key={event.id} className="journey-film-cell" role="listitem">
              <button
                ref={(node) => {
                  itemRefs.current[index] = node;
                }}
                type="button"
                className={`journey-film-card${isActive ? " is-active" : ""}`}
                aria-current={isActive ? "true" : undefined}
                aria-label={`第 ${chapterNo} 幕：${event.title}`}
                onClick={() => onSelectIndex(index)}
                data-journey-film-id={event.id}
              >
                <span className="journey-film-thumb">
                  <JourneyThumbnail artwork={artwork} photo={event.timelinePhoto} sizes="290px"
                    fallback={<span className="journey-film-thumb-fallback" aria-hidden="true">{chapterNo}</span>} />
                  <span className="journey-film-overlay" aria-hidden="true" />
                  <span className="journey-film-caption">
                    <span className="journey-film-index">{chapterNo}</span>
                    <span className="journey-film-title">{event.title}</span>
                  </span>
                </span>
              </button>
            </div>
          );
        })}

        <div className="journey-film-cell" role="listitem">
          <button
            type="button"
            className="journey-film-more"
            onClick={onOpenDirectory}
            aria-haspopup="dialog"
          >
            <MoreHorizontal size={18} strokeWidth={2.2} aria-hidden="true" />
            <span>更多回忆</span>
          </button>
        </div>
      </div>
    </nav>
  );
}
