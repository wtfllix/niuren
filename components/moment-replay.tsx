"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { ArrowLeftIcon, ArrowUpRightIcon, PlayIcon } from "@/components/icons";
import { createDanmakuFeedItems } from "@/lib/comment-feed";
import type { PublicCommentFeedResponse } from "@/lib/comment-types";
import { formatDate } from "@/lib/format";
import type { ResolvedHomeMoment } from "@/lib/home-moments";
import {
  DEFAULT_MEDIA_ROUTE_INDEX,
  getMediaRouteOrder,
  getMediaSource,
} from "@/lib/media-sources";

type MomentReplayProps = {
  intervalMs: number;
  moments: ResolvedHomeMoment[];
};

const trackPositions = [15, 35, 56, 74];
const replayPlaybackRate = 0.9;
const VIDEO_ROUTE_STORAGE_KEY = "niuren-home-video-route";
const VIDEO_LOAD_TIMEOUT_MS = 8_000;
const VIDEO_STALL_TIMEOUT_MS = 6_000;
const MIN_VIDEO_BUFFER_SECONDS = 1.5;

function getBufferedSeconds(video: HTMLVideoElement) {
  for (let index = 0; index < video.buffered.length; index += 1) {
    if (video.buffered.start(index) <= video.currentTime && video.buffered.end(index) >= video.currentTime) {
      return video.buffered.end(index) - video.currentTime;
    }
  }
  return 0;
}

export function MomentReplay({ intervalMs, moments }: MomentReplayProps) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [comments, setComments] = useState<PublicCommentFeedResponse["comments"]>([]);
  const [isPageVisible, setIsPageVisible] = useState(true);
  const [reduceMotion, setReduceMotion] = useState(true);
  const [videoRouteIndex, setVideoRouteIndex] = useState(DEFAULT_MEDIA_ROUTE_INDEX);
  const [videoUnavailable, setVideoUnavailable] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const preferredRouteRef = useRef(DEFAULT_MEDIA_ROUTE_INDEX);
  const routeOrderRef = useRef(getMediaRouteOrder(DEFAULT_MEDIA_ROUTE_INDEX));
  const routePositionRef = useRef(0);
  const pendingResumeTimeRef = useRef<number | null>(null);
  const loadTimeoutRef = useRef<number | null>(null);
  const stallTimeoutRef = useRef<number | null>(null);
  const current = moments[activeIndex];

  const clearLoadTimeout = () => {
    if (loadTimeoutRef.current === null) return;
    window.clearTimeout(loadTimeoutRef.current);
    loadTimeoutRef.current = null;
  };

  const clearStallTimeout = () => {
    if (stallTimeoutRef.current === null) return;
    window.clearTimeout(stallTimeoutRef.current);
    stallTimeoutRef.current = null;
  };

  const rememberCurrentRoute = () => {
    const routeIndex = routeOrderRef.current[routePositionRef.current];
    if (routeIndex === undefined) return;
    preferredRouteRef.current = routeIndex;
    try {
      window.sessionStorage.setItem(VIDEO_ROUTE_STORAGE_KEY, String(routeIndex));
    } catch {
      // sessionStorage may be unavailable in private browsing or restricted contexts.
    }
  };

  const switchToNextVideoRoute = () => {
    const video = videoRef.current;
    if (!video || !current) return;
    clearLoadTimeout();
    clearStallTimeout();

    const nextPosition = routePositionRef.current + 1;
    if (nextPosition >= routeOrderRef.current.length) {
      clearLoadTimeout();
      clearStallTimeout();
      setVideoUnavailable(true);
      return;
    }

    pendingResumeTimeRef.current = Number.isFinite(video.currentTime) ? video.currentTime : null;
    routePositionRef.current = nextPosition;
    setVideoRouteIndex(routeOrderRef.current[nextPosition]);
  };

  const startLoadTimeout = () => {
    const video = videoRef.current;
    if (!video || videoUnavailable) return;
    clearLoadTimeout();
    loadTimeoutRef.current = window.setTimeout(() => {
      loadTimeoutRef.current = null;
      if (!paused && video.readyState < HTMLMediaElement.HAVE_FUTURE_DATA) switchToNextVideoRoute();
    }, VIDEO_LOAD_TIMEOUT_MS);
  };

  const monitorPlaybackStall = () => {
    const video = videoRef.current;
    if (!video || paused || video.ended || videoUnavailable || stallTimeoutRef.current !== null) return;
    stallTimeoutRef.current = window.setTimeout(() => {
      stallTimeoutRef.current = null;
      if (
        !paused
        && !video.ended
        && video.readyState < HTMLMediaElement.HAVE_FUTURE_DATA
        && getBufferedSeconds(video) < MIN_VIDEO_BUFFER_SECONDS
      ) {
        switchToNextVideoRoute();
      }
    }, VIDEO_STALL_TIMEOUT_MS);
  };

  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const updatePreference = () => setReduceMotion(media.matches);
    updatePreference();
    media.addEventListener("change", updatePreference);
    return () => media.removeEventListener("change", updatePreference);
  }, []);

  useEffect(() => {
    try {
      const savedRoute = Number(window.sessionStorage.getItem(VIDEO_ROUTE_STORAGE_KEY));
      if (Number.isInteger(savedRoute)) preferredRouteRef.current = getMediaRouteOrder(savedRoute)[0];
    } catch {
      // sessionStorage may be unavailable in private browsing or restricted contexts.
    }
  }, []);

  useEffect(() => {
    if (loadTimeoutRef.current !== null) window.clearTimeout(loadTimeoutRef.current);
    if (stallTimeoutRef.current !== null) window.clearTimeout(stallTimeoutRef.current);
    loadTimeoutRef.current = null;
    stallTimeoutRef.current = null;
    routeOrderRef.current = getMediaRouteOrder(preferredRouteRef.current);
    routePositionRef.current = 0;
    pendingResumeTimeRef.current = null;
    setVideoRouteIndex(routeOrderRef.current[0]);
    setVideoUnavailable(false);
  }, [current?.videoSrc]);

  useEffect(() => () => {
    if (loadTimeoutRef.current !== null) window.clearTimeout(loadTimeoutRef.current);
    if (stallTimeoutRef.current !== null) window.clearTimeout(stallTimeoutRef.current);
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
    if (paused || videoUnavailable) {
      video.pause();
      return;
    }
    void video.play().catch(() => undefined);
  }, [activeIndex, paused, videoRouteIndex, videoUnavailable]);

  useEffect(() => {
    if (paused || moments.length < 2) return;
    const timer = window.setTimeout(
      () => setActiveIndex((current) => (current + 1) % moments.length),
      intervalMs,
    );
    return () => window.clearTimeout(timer);
  }, [activeIndex, intervalMs, moments.length, paused]);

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
          src={getMediaSource(current.videoSrc, videoRouteIndex)}
          poster={current.posterSrc}
          muted
          autoPlay={!reduceMotion}
          playsInline
          preload="metadata"
          onLoadStart={startLoadTimeout}
          onLoadedMetadata={(event) => {
            const resumeTime = pendingResumeTimeRef.current;
            if (resumeTime !== null && Number.isFinite(event.currentTarget.duration)) {
              event.currentTarget.currentTime = Math.min(Math.max(resumeTime, 0), event.currentTarget.duration);
            }
            pendingResumeTimeRef.current = null;
            event.currentTarget.defaultPlaybackRate = replayPlaybackRate;
            event.currentTarget.playbackRate = replayPlaybackRate;
          }}
          onCanPlay={clearLoadTimeout}
          onPlaying={() => {
            clearLoadTimeout();
            clearStallTimeout();
            rememberCurrentRoute();
          }}
          onTimeUpdate={(event) => {
            if (getBufferedSeconds(event.currentTarget) >= MIN_VIDEO_BUFFER_SECONDS) clearStallTimeout();
          }}
          onWaiting={monitorPlaybackStall}
          onStalled={monitorPlaybackStall}
          onError={switchToNextVideoRoute}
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
