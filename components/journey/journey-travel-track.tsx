"use client";

import Image from "next/image";
import { type CSSProperties, useCallback, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, List } from "lucide-react";
import {
  computeJourneyYearBounds,
  formatChapterNumber,
} from "@/lib/journey-helpers";
import type { ResolvedTimelineEvent } from "@/lib/timeline-events";

type JourneyTravelTrackProps = {
  events: readonly ResolvedTimelineEvent[];
  activeIndex: number;
  onSelectIndex: (index: number) => void;
  onPrev: () => void;
  onNext: () => void;
  onOpenDirectory: () => void;
};

export function JourneyTravelTrack({
  events,
  activeIndex,
  onSelectIndex,
  onPrev,
  onNext,
  onOpenDirectory,
}: JourneyTravelTrackProps) {
  const railRef = useRef<HTMLDivElement>(null);
  const lastIndexRef = useRef(activeIndex);
  const [dragRatio, setDragRatio] = useState<number | null>(null);
  const [prevActiveIndex, setPrevActiveIndex] = useState(activeIndex);
  const [carDurationMs, setCarDurationMs] = useState(340);

  if (prevActiveIndex !== activeIndex) {
    const distance = Math.abs(activeIndex - prevActiveIndex);
    setPrevActiveIndex(activeIndex);
    setCarDurationMs(Math.min(520, 300 + distance * 22));
  }

  const total = events.length;
  const { startYear, endYear } = computeJourneyYearBounds(events);
  const baseRatio = total > 1 ? activeIndex / (total - 1) : 0;
  const displayRatio = dragRatio ?? baseRatio;
  const progressPercent = `${(displayRatio * 100).toFixed(3)}%`;
  const isDragging = dragRatio !== null;
  const isFirst = activeIndex <= 0;
  const isLast = activeIndex >= total - 1;
  const currentCounter = `${formatChapterNumber(activeIndex)} / ${String(total).padStart(2, "0")}`;
  const currentEvent = events[activeIndex];

  const updateFromClientX = useCallback(
    (clientX: number) => {
      const rail = railRef.current;
      if (!rail || total <= 1) return;
      const rect = rail.getBoundingClientRect();
      if (rect.width <= 0) return;
      const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      setDragRatio(ratio);
      const nearestIndex = Math.round(ratio * (total - 1));
      if (nearestIndex !== lastIndexRef.current) {
        lastIndexRef.current = nearestIndex;
        onSelectIndex(nearestIndex);
      }
    },
    [onSelectIndex, total],
  );

  const handleCarPointerDown = (event: React.PointerEvent<HTMLSpanElement>) => {
    if (event.button !== 0 || total <= 1) return;
    event.preventDefault();
    lastIndexRef.current = activeIndex;
    event.currentTarget.setPointerCapture(event.pointerId);
    updateFromClientX(event.clientX);
  };

  const handleCarPointerMove = (event: React.PointerEvent<HTMLSpanElement>) => {
    if (!isDragging) return;
    updateFromClientX(event.clientX);
  };

  const handleCarPointerEnd = (event: React.PointerEvent<HTMLSpanElement>) => {
    if (!isDragging) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    setDragRatio(null);
  };

  const handleCarKeyDown = (event: React.KeyboardEvent<HTMLSpanElement>) => {
    if (total <= 1) return;
    if (event.key === "ArrowRight" || event.key === "ArrowUp") {
      event.preventDefault();
      onSelectIndex(Math.min(total - 1, activeIndex + 1));
    } else if (event.key === "ArrowLeft" || event.key === "ArrowDown") {
      event.preventDefault();
      onSelectIndex(Math.max(0, activeIndex - 1));
    } else if (event.key === "Home") {
      event.preventDefault();
      onSelectIndex(0);
    } else if (event.key === "End") {
      event.preventDefault();
      onSelectIndex(total - 1);
    }
  };

  return (
    <footer className="journey-track-footer" aria-label="旅行时间轨道与章节控制">
      {/* 第一行：起止年份 + 小车时间轨道 + 全部章节入口 */}
      <div className="journey-track-top-row">
        <div className="journey-track-rail-wrap">
          {startYear ? (
            <span className="journey-track-year is-start">{startYear}</span>
          ) : null}

          <div
            ref={railRef}
            className={`journey-track-rail${isDragging ? " is-dragging" : ""}`}
            role="group"
            aria-label="按时间顺序切换章节"
          >
            {/* 手绘田园小径轨迹：轻微自然起伏的铅笔/水彩双线小路 */}
            <svg
              className="journey-track-trail-svg"
              viewBox="0 0 1000 28"
              preserveAspectRatio="none"
              aria-hidden="true"
            >
              <path
                className="journey-track-trail-shadow"
                d="M 0 16 Q 125 11, 250 15 T 500 14 T 750 16 T 1000 13"
              />
              <path
                className="journey-track-trail-base"
                d="M 0 15 Q 125 10, 250 14 T 500 13 T 750 15 T 1000 12"
              />
            </svg>
            <div
              className={`journey-track-line-progress${isDragging ? " is-dragging" : ""}`}
              style={
                {
                  "--car-ratio": displayRatio,
                  "--car-dur": `${carDurationMs}ms`,
                } as CSSProperties
              }
              aria-hidden="true"
            />

            <div
              className={`journey-track-car-position${isDragging ? " is-dragging" : ""}`}
              style={{
                "--car-position": progressPercent,
                "--car-dur": `${carDurationMs}ms`,
              } as CSSProperties}
            >
              <span
                className={`journey-track-car${isDragging ? " is-dragging" : ""}`}
                role="slider"
                tabIndex={0}
                aria-label="拖拽旅行小车切换章节"
                aria-valuemin={1}
                aria-valuemax={Math.max(1, total)}
                aria-valuenow={activeIndex + 1}
                aria-valuetext={
                  currentEvent
                    ? `第 ${formatChapterNumber(activeIndex)} 幕：${currentEvent.title}`
                    : undefined
                }
                title="按住拖拽小车前进或后退切换章节"
                onPointerDown={handleCarPointerDown}
                onPointerMove={handleCarPointerMove}
                onPointerUp={handleCarPointerEnd}
                onPointerCancel={handleCarPointerEnd}
                onKeyDown={handleCarKeyDown}
              >
                <Image
                  src="/images/timeline-traveler-car.png"
                  alt=""
                  width={56}
                  height={56}
                  sizes="56px"
                  draggable={false}
                />
              </span>
            </div>

            <div className="journey-track-nodes">
              {events.map((event, index) => {
                const nodePercent =
                  total > 1 ? `${((index / (total - 1)) * 100).toFixed(3)}%` : "50%";
                const isActive = index === activeIndex;
                const isVisited = index < activeIndex;
                const chapterNo = formatChapterNumber(index);

                return (
                  <button
                    key={event.id}
                    type="button"
                    className={`journey-track-node${isActive ? " is-active" : ""}${isVisited ? " is-visited" : ""}`}
                    style={{ left: nodePercent }}
                    onClick={() => onSelectIndex(index)}
                    aria-current={isActive ? "true" : undefined}
                    aria-label={`跳转到第 ${chapterNo} 幕：${event.title}（${event.date}）`}
                    title={`${chapterNo} · ${event.title}（${event.date}）`}
                    data-journey-node-id={event.id}
                  >
                    <span className="journey-track-dot" aria-hidden="true" />
                  </button>
                );
              })}
            </div>
          </div>

          {endYear ? (
            <span className="journey-track-year is-end">{endYear}</span>
          ) : null}
        </div>

        <button
          type="button"
          className="journey-directory-pill is-directory"
          onClick={onOpenDirectory}
          aria-haspopup="dialog"
        >
          <List size={15} strokeWidth={2.1} aria-hidden="true" />
          <span>全部章节</span>
        </button>
      </div>

      {/* 第二行：居中奶油浮胶囊（上一幕 | 01 / 21 | 下一幕） */}
      <div className="journey-chapter-controls">
        <div className="journey-chapter-pill-bar">
          <button
            type="button"
            className="journey-pill-step"
            onClick={onPrev}
            disabled={isFirst}
            aria-label="上一幕"
          >
            <ChevronLeft size={16} strokeWidth={2.2} aria-hidden="true" />
            <span>上一幕</span>
          </button>

          <span className="journey-chapter-counter" aria-live="polite">
            {currentCounter}
          </span>

          <button
            type="button"
            className="journey-pill-step"
            onClick={onNext}
            disabled={isLast}
            aria-label="下一幕"
          >
            <span>下一幕</span>
            <ChevronRight size={16} strokeWidth={2.2} aria-hidden="true" />
          </button>
        </div>
      </div>
    </footer>
  );
}
