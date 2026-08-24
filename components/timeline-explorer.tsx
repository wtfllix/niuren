"use client";

import Image from "next/image";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowUpRightIcon } from "@/components/icons";
import { PersonModal } from "@/components/person-modal";
import type { Person } from "@/lib/types";
import { copy } from "@/lib/copy";

type TimelinePoint = {
  x: number;
  y: number;
};

const TOP_PADDING = 190;
const ROW_GAP = 390;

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
    return `M ${point.x} 0 C ${point.x} ${point.y * .42}, ${point.x} ${point.y * .72}, ${point.x} ${point.y} C ${point.x - 60} ${point.y + 35}, ${point.x + 60} ${point.y + 35}, ${point.x + 150} ${point.y}`;
  }

  return points.reduce((path, point, index) => {
    if (index === 0) return `M ${point.x} 0 C ${point.x} ${point.y * .42}, ${point.x} ${point.y * .72}, ${point.x} ${point.y}`;
    const previous = points[index - 1];
    const middleY = (previous.y + point.y) / 2;
    return `${path} C ${previous.x} ${middleY}, ${point.x} ${middleY}, ${point.x} ${point.y}`;
  }, "");
}

export function TimelineExplorer({ people }: { people: Person[] }) {
  const [visibleCards, setVisibleCards] = useState<Set<string>>(new Set());
  const [selectedPerson, setSelectedPerson] = useState<Person | null>(null);
  const closePersonModal = useCallback(() => setSelectedPerson(null), []);
  const stageRef = useRef<HTMLDivElement>(null);
  const pathRef = useRef<SVGPathElement>(null);

  const points = useMemo(() => buildPoints(people.length), [people.length]);
  const path = useMemo(() => buildPath(points), [points]);
  const stageHeight = people.length ? TOP_PADDING * 2 + (people.length - 1) * ROW_GAP : 400;

  useEffect(() => {
    const stage = stageRef.current;
    const line = pathRef.current;
    if (!stage || !line) return;

    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let frame = 0;
    const draw = () => {
      frame = 0;
      const rect = stage.getBoundingClientRect();
      const viewportMarker = window.innerHeight * 0.68;
      const progress = Math.min(1, Math.max(0, (viewportMarker - rect.top) / Math.max(rect.height, 1)));

      if (reduceMotion) {
        line.style.strokeDashoffset = "0";
        return;
      }

      line.style.strokeDashoffset = String(1 - progress);
    };
    const requestDraw = () => {
      if (!frame) frame = window.requestAnimationFrame(draw);
    };

    draw();
    window.addEventListener("scroll", requestDraw, { passive: true });
    window.addEventListener("resize", requestDraw);
    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      window.removeEventListener("scroll", requestDraw);
      window.removeEventListener("resize", requestDraw);
    };
  }, [path]);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const cards = Array.from(stage.querySelectorAll<HTMLElement>("[data-timeline-card]"));
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    if (reduceMotion) return;

    const observer = new IntersectionObserver(
      (entries) => {
        setVisibleCards((current) => {
          const next = new Set(current);
          entries.forEach((entry) => {
            if (entry.isIntersecting) next.add((entry.target as HTMLElement).dataset.timelineCard ?? "");
          });
          return next;
        });
      },
      { rootMargin: "0px 0px -12%", threshold: 0.18 },
    );
    cards.forEach((card) => observer.observe(card));
    return () => observer.disconnect();
  }, [people]);

  return (
    <section id="timeline-title" className="timeline-section" aria-label={copy.timeline.title}>
      {people.length ? (
        <div ref={stageRef} className="timeline-stage" style={{ height: stageHeight }}>
          <svg className="timeline-line" viewBox={`0 0 1000 ${stageHeight}`} preserveAspectRatio="none" aria-hidden="true">
            <path className="timeline-line-base" d={path} />
            <path ref={pathRef} data-journey-segment data-journey-order="2" className="timeline-line-progress" d={path} pathLength="1" />
          </svg>

          {people.map((person, index) => {
            const point = points[index];
            const year = person.firstSeen.slice(0, 4);
            const showYear = index === 0 || people[index - 1].firstSeen.slice(0, 4) !== year;
            const visible = visibleCards.has(person.id);

            return (
              <div key={person.id}>
                {showYear ? (
                  <span
                    className="timeline-year"
                    style={{ left: point.x > 500 ? "8%" : "81%", top: point.y - 105 }}
                  >
                    {year}
                  </span>
                ) : null}
                <article
                  data-timeline-card={person.id}
                  className={`timeline-node ${visible ? "is-visible" : ""}`}
                  style={{ left: `${point.x / 10}%`, top: point.y }}
                >
                  <button
                    type="button"
                    className="polaroid"
                    onClick={() => setSelectedPerson(person)}
                    aria-haspopup="dialog"
                    style={{ "--card-tilt": `${index % 2 ? 1.8 : -1.8}deg` } as React.CSSProperties}
                  >
                    <span className="pin" aria-hidden="true" />
                    <span className="polaroid-photo">
                      <Image
                        src={person.timelinePhoto}
                        alt={`${person.name}${copy.accessibility.photoAltSuffix}`}
                        fill
                        priority={index < 2}
                        sizes="(max-width: 760px) 78vw, 310px"
                      />
                    </span>
                    <span className="polaroid-caption">
                      <span>
                        <strong>{person.name}</strong>
                        <small>{person.firstSeen.replaceAll("-", ".")}</small>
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
      {selectedPerson ? <PersonModal person={selectedPerson} onClose={closePersonModal} /> : null}
    </section>
  );
}
