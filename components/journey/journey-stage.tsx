"use client";

import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { JourneyBrandHeader } from "@/components/journey/journey-brand-header";
import { JourneyChapterDirectory } from "@/components/journey/journey-chapter-directory";
import { JourneyEventArchive } from "@/components/journey/journey-event-archive";
import { JourneyFilmstrip } from "@/components/journey/journey-filmstrip";
import { JourneyScene } from "@/components/journey/journey-scene";
import { JourneyTravelTrack } from "@/components/journey/journey-travel-track";
import type { JourneyArtworkMap } from "@/lib/journey-artworks";
import { resolveInitialChapterIndex } from "@/lib/journey-helpers";
import type { ResolvedTimelineEvent } from "@/lib/timeline-events";

type JourneyStageProps = {
  events: ResolvedTimelineEvent[];
  artworks: JourneyArtworkMap;
};

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
}

export function JourneyStage({ events, artworks }: JourneyStageProps) {
  const searchParams = useSearchParams();
  const eventQueryParam = searchParams.get("event");

  const [activeIndex, setActiveIndex] = useState<number>(() =>
    resolveInitialChapterIndex(events, eventQueryParam),
  );
  const [syncedQueryParam, setSyncedQueryParam] = useState<string | null>(eventQueryParam);
  const [directoryOpen, setDirectoryOpen] = useState(false);

  // 响应外部导航带入的新 ?event=<id> 参数（避免在 effect 中同步 setState）
  if (eventQueryParam !== syncedQueryParam) {
    setSyncedQueryParam(eventQueryParam);
    if (eventQueryParam) {
      const matched = events.findIndex((item) => item.id === eventQueryParam);
      if (matched >= 0) {
        setActiveIndex(matched);
      }
    }
  }

  const currentEvent = events[activeIndex] ?? events[0];
  const currentArtwork = currentEvent ? (artworks[currentEvent.id] ?? null) : null;

  const selectChapter = useCallback(
    (nextIndex: number) => {
      if (!events.length) return;
      const clamped = Math.max(0, Math.min(events.length - 1, nextIndex));
      setActiveIndex(clamped);

      const nextEvent = events[clamped];
      if (nextEvent && typeof window !== "undefined") {
        const url = new URL(window.location.href);
        url.searchParams.set("event", nextEvent.id);
        setSyncedQueryParam(nextEvent.id);
        window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
      }
    },
    [events],
  );

  const goPrev = useCallback(() => {
    selectChapter(activeIndex - 1);
  }, [activeIndex, selectChapter]);

  const goNext = useCallback(() => {
    selectChapter(activeIndex + 1);
  }, [activeIndex, selectChapter]);

  // 键盘左右方向键切换章节：当用户正在输入留言或打开弹层时不打断
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || directoryOpen) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (isEditableElement(event.target)) return;
      if (event.key === "ArrowLeft") {
        event.preventDefault();
        goPrev();
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        goNext();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [directoryOpen, goPrev, goNext]);

  if (!currentEvent) {
    return (
      <div className="journey-shell journey-empty-shell">
        <JourneyBrandHeader />
        <div className="journey-empty-state">
          <p>暂时还没有记录户外旅程章节。</p>
        </div>
      </div>
    );
  }

  const isFirst = activeIndex <= 0;
  const isLast = activeIndex >= events.length - 1;

  return (
    <div
      className="journey-shell"
      data-journey-active-event={currentEvent.id}
      data-journey-active-index={activeIndex}
    >
      {/* A: 顶部品牌区 */}
      <JourneyBrandHeader />

      {/* B + C: 主事件展台（左 55% 沉浸场景 + 右 45% 事件详情档案） */}
      <div className="journey-main-stage">
        <button
          type="button"
          className="journey-edge-arrow is-prev"
          onClick={goPrev}
          disabled={isFirst}
          aria-label="切换至上一幕"
        >
          <ChevronLeft size={22} strokeWidth={2.2} aria-hidden="true" />
        </button>

        <div className="journey-stage-grid">
          <JourneyScene
            event={currentEvent}
            chapterIndex={activeIndex}
            artwork={currentArtwork}
          />
          <JourneyEventArchive event={currentEvent} />
        </div>

        <button
          type="button"
          className="journey-edge-arrow is-next"
          onClick={goNext}
          disabled={isLast}
          aria-label="切换至下一幕"
        >
          <ChevronRight size={22} strokeWidth={2.2} aria-hidden="true" />
        </button>
      </div>

      {/* D: 底部胶片轮播导航 */}
      <JourneyFilmstrip
        events={events}
        artworks={artworks}
        activeIndex={activeIndex}
        onSelectIndex={selectChapter}
        onOpenDirectory={() => setDirectoryOpen(true)}
      />

      {/* E: 底部旅行时间轨道及操作区 */}
      <JourneyTravelTrack
        events={events}
        activeIndex={activeIndex}
        onSelectIndex={selectChapter}
        onPrev={goPrev}
        onNext={goNext}
        onOpenDirectory={() => setDirectoryOpen(true)}
      />

      {/* 全部章节目录弹层 */}
      <JourneyChapterDirectory
        open={directoryOpen}
        events={events}
        artworks={artworks}
        activeIndex={activeIndex}
        onSelectIndex={selectChapter}
        onClose={() => setDirectoryOpen(false)}
      />
    </div>
  );
}
