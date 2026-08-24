"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { ArrowLeftIcon, ArrowUpRightIcon, PlayIcon } from "@/components/icons";
import { createDanmakuFeedItems } from "@/lib/comment-feed";
import type { PublicCommentFeedResponse } from "@/lib/comment-types";
import { formatDate } from "@/lib/format";
import type { ResolvedHomeMoment } from "@/lib/home-moments";

type MomentReplayProps = {
  intervalMs: number;
  moments: ResolvedHomeMoment[];
};

const trackPositions = [15, 35, 56, 74];
const replayPlaybackRate = 0.9;

export function MomentReplay({ intervalMs, moments }: MomentReplayProps) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [comments, setComments] = useState<PublicCommentFeedResponse["comments"]>([]);
  const [isPageVisible, setIsPageVisible] = useState(true);
  const [reduceMotion, setReduceMotion] = useState(true);
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const updatePreference = () => setReduceMotion(media.matches);
    updatePreference();
    media.addEventListener("change", updatePreference);
    return () => media.removeEventListener("change", updatePreference);
  }, []);

  useEffect(() => {
    const updateVisibility = () => setIsPageVisible(document.visibilityState === "visible");
    updateVisibility();
    document.addEventListener("visibilitychange", updateVisibility);
    return () => document.removeEventListener("visibilitychange", updateVisibility);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void fetch("/api/v1/comments", { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        const result = await response.json() as PublicCommentFeedResponse;
        if (response.ok && result.enabled) setComments(result.comments);
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
      });
    return () => controller.abort();
  }, []);

  const paused = reduceMotion || !isPageVisible;

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    if (paused) {
      video.pause();
      return;
    }
    void video.play().catch(() => undefined);
  }, [activeIndex, paused]);

  useEffect(() => {
    if (paused || moments.length < 2) return;
    const timer = window.setTimeout(
      () => setActiveIndex((current) => (current + 1) % moments.length),
      intervalMs,
    );
    return () => window.clearTimeout(timer);
  }, [activeIndex, intervalMs, moments.length, paused]);

  const current = moments[activeIndex];
  const currentComments = useMemo(
    () => comments.filter((comment) => comment.personId === current?.personId).slice(0, 2),
    [comments, current?.personId],
  );
  const displayItems = useMemo(
    () => current ? createDanmakuFeedItems(current.messages, currentComments, 4) : [],
    [current, currentComments],
  );

  if (!current) return null;

  const goTo = (index: number) => setActiveIndex((index + moments.length) % moments.length);

  return (
    <section
      className="moment-replay"
      aria-label="暧昧瞬间回放"
      onKeyDown={(event) => {
        if (event.key === "ArrowLeft") goTo(activeIndex - 1);
        if (event.key === "ArrowRight") goTo(activeIndex + 1);
        if (event.key === "Home") goTo(0);
        if (event.key === "End") goTo(moments.length - 1);
      }}
    >
      <header className="moment-replay-header">
        <div className="moment-replay-current" aria-live="polite">
          <p>{current.personName} · {formatDate(current.date)}</p>
          <h2>{current.shortTitle}</h2>
        </div>
      </header>

      <div
        className="moment-replay-stage"
        style={{
          "--moment-focus-desktop": current.focus.desktop,
          "--moment-focus-mobile": current.focus.mobile,
        } as CSSProperties}
      >
        <video
          ref={videoRef}
          key={current.videoId}
          className="moment-replay-image"
          src={current.videoSrc}
          poster={current.posterSrc}
          muted
          autoPlay={!reduceMotion}
          playsInline
          preload="metadata"
          onLoadedMetadata={(event) => {
            event.currentTarget.defaultPlaybackRate = replayPlaybackRate;
            event.currentTarget.playbackRate = replayPlaybackRate;
          }}
          onEnded={() => goTo(activeIndex + 1)}
        />
        <div className="moment-replay-shade" aria-hidden="true" />

        <div key={`${current.videoId}-danmaku`} className="moment-replay-danmaku">
          {displayItems.map((item, index) => {
            const style = {
              "--track": `${trackPositions[index % trackPositions.length]}%`,
              "--duration": `${11 + (index % 3) * 2}s`,
              "--delay": `-${index * 1.7}s`,
            } as CSSProperties;
            return item.kind === "comment" ? (
              <Link
                key={item.id}
                className="moment-danmaku-item is-comment"
                href={`/people/${item.personSlug}`}
                style={style}
                aria-label={`${item.text}，查看${item.personName}的页面`}
              >
                <small>留言</small>{item.text}<ArrowUpRightIcon />
              </Link>
            ) : (
              <span key={item.id} className="moment-danmaku-item" style={style} aria-hidden="true">
                {item.text}
              </span>
            );
          })}
        </div>

      </div>

      <footer className="moment-replay-footer">
        <div className="moment-replay-controls">
          <button type="button" onClick={() => goTo(activeIndex - 1)} aria-label="上一段">
            <ArrowLeftIcon />
          </button>
          <div className="moment-replay-dots" aria-label="选择回放片段">
            {moments.map((moment, index) => (
              <button
                key={moment.videoId}
                type="button"
                className={index === activeIndex ? "is-active" : ""}
                onClick={() => goTo(index)}
                aria-label={`第 ${index + 1} 段：${moment.personName}`}
                aria-current={index === activeIndex ? "true" : undefined}
              />
            ))}
          </div>
          <button type="button" onClick={() => goTo(activeIndex + 1)} aria-label="下一段">
            <ArrowLeftIcon className="is-next" />
          </button>
        </div>

        <div className="moment-replay-actions">
          <a className="moment-watch-button" href={current.bilibiliUrl} target="_blank" rel="noopener noreferrer">
            <PlayIcon />
            观看原片
          </a>
        </div>
      </footer>
    </section>
  );
}
