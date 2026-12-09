"use client";

import Link from "next/link";
import Image from "next/image";
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { ArrowLeftIcon, ArrowUpRightIcon, PlayIcon } from "@/components/icons";
import { createDanmakuFeedItems } from "@/lib/comment-feed";
import type { PublicCommentFeedResponse } from "@/lib/comment-types";
import { formatDate } from "@/lib/format";
import type { HomePromotion, ResolvedHomeMoment } from "@/lib/home-moments";
import {
  DEFAULT_MEDIA_ROUTE_INDEX,
  getMediaRouteOrder,
  getMediaSource,
} from "@/lib/media-sources";
import styles from "./moment-replay.module.css";

type MomentReplayProps = {
  intervalMs: number;
  moments: ResolvedHomeMoment[];
  promotion?: HomePromotion;
};

type ReplayItem =
  | ({ kind: "moment" } & ResolvedHomeMoment)
  | (NonNullable<MomentReplayProps["promotion"]> & { kind: "promotion" });

const trackPositions = [15, 35, 56, 74];
const replayPlaybackRate = 0.9;
const VIDEO_ROUTE_STORAGE_KEY = "niuren-home-video-route";
const VIDEO_LOAD_TIMEOUT_MS = 8_000;
const VIDEO_STALL_TIMEOUT_MS = 6_000;
const MIN_VIDEO_BUFFER_SECONDS = 1.5;
const MOBILE_VIDEO_QUERY = "(max-width: 760px), (max-width: 900px) and (pointer: coarse)";

type NavigatorWithConnection = Navigator & {
  connection?: EventTarget & { saveData?: boolean };
};

function getBufferedSeconds(video: HTMLVideoElement) {
  for (let index = 0; index < video.buffered.length; index += 1) {
    if (video.buffered.start(index) <= video.currentTime && video.buffered.end(index) >= video.currentTime) {
      return video.buffered.end(index) - video.currentTime;
    }
  }
  return 0;
}

export function MomentReplay({ intervalMs, moments, promotion }: MomentReplayProps) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [comments, setComments] = useState<PublicCommentFeedResponse["comments"]>([]);
  const [isPageVisible, setIsPageVisible] = useState(true);
  const [isInViewport, setIsInViewport] = useState(false);
  const [reduceMotion, setReduceMotion] = useState(true);
  const [automaticPlaybackAllowed, setAutomaticPlaybackAllowed] = useState(false);
  const [playbackRequested, setPlaybackRequested] = useState(false);
  const [videoRouteIndex, setVideoRouteIndex] = useState(DEFAULT_MEDIA_ROUTE_INDEX);
  const [videoUnavailable, setVideoUnavailable] = useState(false);
  const replayRef = useRef<HTMLElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const hasAutoPlayedRef = useRef(false);
  const preferredRouteRef = useRef(DEFAULT_MEDIA_ROUTE_INDEX);
  const routeOrderRef = useRef(getMediaRouteOrder(DEFAULT_MEDIA_ROUTE_INDEX));
  const routePositionRef = useRef(0);
  const pendingResumeTimeRef = useRef<number | null>(null);
  const loadTimeoutRef = useRef<number | null>(null);
  const stallTimeoutRef = useRef<number | null>(null);
  const momentItems: ReplayItem[] = moments.map((moment) => ({ ...moment, kind: "moment" }));
  const promotionItem: ReplayItem | undefined = promotion ? { ...promotion, kind: "promotion" } : undefined;
  const items = promotionItem
    ? promotionItem.placement === "first" ? [promotionItem, ...momentItems] : [...momentItems, promotionItem]
    : momentItems;
  const current = items[activeIndex];
  const currentVideoSrc = current?.kind === "moment" ? current.videoSrc : undefined;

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
    if (!video || current?.kind !== "moment" || !playbackRequested) return;
    clearLoadTimeout();
    clearStallTimeout();

    const nextPosition = routePositionRef.current + 1;
    if (nextPosition >= routeOrderRef.current.length) {
      clearLoadTimeout();
      clearStallTimeout();
      setVideoUnavailable(true);
      setPlaybackRequested(false);
      return;
    }

    pendingResumeTimeRef.current = Number.isFinite(video.currentTime) ? video.currentTime : null;
    routePositionRef.current = nextPosition;
    setVideoRouteIndex(routeOrderRef.current[nextPosition]);
  };

  const startLoadTimeout = () => {
    const video = videoRef.current;
    if (!video || videoUnavailable || !playbackRequested) return;
    clearLoadTimeout();
    loadTimeoutRef.current = window.setTimeout(() => {
      loadTimeoutRef.current = null;
      if (!paused && video.readyState < HTMLMediaElement.HAVE_FUTURE_DATA) switchToNextVideoRoute();
    }, VIDEO_LOAD_TIMEOUT_MS);
  };

  const monitorPlaybackStall = () => {
    const video = videoRef.current;
    if (
      !video
      || paused
      || !playbackRequested
      || video.ended
      || videoUnavailable
      || stallTimeoutRef.current !== null
    ) return;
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
    const mobile = window.matchMedia(MOBILE_VIDEO_QUERY);
    const connection = (navigator as NavigatorWithConnection).connection;
    const updateAutomaticPlayback = () => {
      setAutomaticPlaybackAllowed(!mobile.matches && connection?.saveData !== true);
    };

    updateAutomaticPlayback();
    mobile.addEventListener("change", updateAutomaticPlayback);
    connection?.addEventListener("change", updateAutomaticPlayback);
    return () => {
      mobile.removeEventListener("change", updateAutomaticPlayback);
      connection?.removeEventListener("change", updateAutomaticPlayback);
    };
  }, []);

  useEffect(() => {
    const section = replayRef.current;
    if (!section || typeof IntersectionObserver === "undefined") {
      setIsInViewport(true);
      return;
    }

    const observer = new IntersectionObserver(
      ([entry]) => setIsInViewport(entry.isIntersecting),
      { rootMargin: "120px 0px", threshold: 0.15 },
    );
    observer.observe(section);
    return () => observer.disconnect();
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
    if (
      hasAutoPlayedRef.current
      || current?.kind !== "moment"
      || !automaticPlaybackAllowed
      || reduceMotion
      || !isInViewport
    ) return;
    hasAutoPlayedRef.current = true;
    setPlaybackRequested(true);
  }, [automaticPlaybackAllowed, current?.kind, isInViewport, reduceMotion]);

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
  }, [currentVideoSrc]);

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

  const paused = reduceMotion || !isPageVisible || !isInViewport || !playbackRequested;

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    if (paused || videoUnavailable || !playbackRequested) {
      video.pause();
      return;
    }
    void video.play().catch(() => undefined);
  }, [activeIndex, paused, playbackRequested, videoRouteIndex, videoUnavailable]);

  useEffect(() => {
    if (playbackRequested || reduceMotion || !isPageVisible || !isInViewport || items.length < 2) return;
    const timer = window.setTimeout(
      () => setActiveIndex((current) => (current + 1) % items.length),
      intervalMs,
    );
    return () => window.clearTimeout(timer);
  }, [activeIndex, intervalMs, isInViewport, isPageVisible, items.length, playbackRequested, reduceMotion]);

  const currentComments = useMemo(
    () => current?.kind === "moment" ? comments.filter((comment) => comment.personId === current.personId).slice(0, 2) : [],
    [comments, current],
  );
  const displayItems = useMemo(
    () => current?.kind === "moment" ? createDanmakuFeedItems(current.messages, currentComments, 4) : [],
    [current, currentComments],
  );

  if (!current) return null;

  const playMoment = (index: number) => {
    const nextIndex = (index + items.length) % items.length;
    if (nextIndex === activeIndex && videoRef.current?.ended) videoRef.current.currentTime = 0;
    setActiveIndex(nextIndex);
    setPlaybackRequested(items[nextIndex]?.kind === "moment");
  };

  const showNextPoster = () => {
    setPlaybackRequested(false);
    setActiveIndex((index) => (index + 1) % items.length);
  };

  const toggleCurrentClip = () => {
    if (current.kind !== "moment" || !current.videoSrc) return;
    if (playbackRequested && !paused) {
      setPlaybackRequested(false);
      return;
    }
    if (videoRef.current?.ended) videoRef.current.currentTime = 0;
    setPlaybackRequested(true);
  };

  const storyDescription =
    current.kind === "promotion"
      ? current.shortTitle !== current.headline
        ? current.shortTitle
        : current.description
      : current.description
        || (current.videoTitle && current.videoTitle !== current.shortTitle
          ? current.videoTitle
          : current.messages.length > 0
            ? current.messages.slice(0, 2).join(" · ")
            : `来自「${current.personName}」的户外精彩片段。`);

  const slideKey = current.kind === "promotion" ? current.id : current.videoId;

  return (
    <section
      ref={replayRef}
      className={`moment-replay ${styles.exhibitionFrame}${current.kind === "promotion" ? " is-promotion" : ""}`}
      aria-label="首页精选轮播"
      onKeyDown={(event) => {
        if (event.key === "ArrowLeft") playMoment(activeIndex - 1);
        if (event.key === "ArrowRight") playMoment(activeIndex + 1);
        if (event.key === "Home") playMoment(0);
        if (event.key === "End") playMoment(items.length - 1);
      }}
    >
      {current.kind === "moment" && <header className="moment-replay-header">
        <div className="moment-replay-current" aria-live="polite">
          <p>{current.personName} · {formatDate(current.date)}</p>
          <h2>{current.shortTitle}</h2>
        </div>
      </header>}

      <div className={styles.exhibitionBoard}>
        <div className={`moment-replay-body ${styles.exhibitionBody}`}>
          <aside className={`moment-replay-story ${styles.exhibitionPlaque}`} aria-live="polite">
            <div key={slideKey} className={styles.plaqueContent}>
              <div className={`moment-story-meta ${styles.plaqueMeta}`}>
                <span className={`moment-story-tag ${styles.plaqueTag}${current.kind === "promotion" ? ` is-promo ${styles.plaqueTagPromo}` : ""}`}>
                  {current.kind === "promotion" ? current.eyebrow : current.personName}
                </span>
                {current.kind === "moment" ? (
                  <time className={`moment-story-date ${styles.plaqueDate}`} dateTime={current.date}>
                    {formatDate(current.date)}
                  </time>
                ) : null}
              </div>

              <div className={`moment-story-copy ${styles.plaqueCopy}`}>
                <h2 className={`moment-story-title ${styles.plaqueTitle}${current.kind === "promotion" ? ` ${styles.plaqueTitlePromo}` : ""}`}>
                  {current.kind === "promotion" ? current.headline : current.shortTitle}
                </h2>
                <span className={styles.plaqueDivider} aria-hidden="true" />
                <p className={`moment-story-desc ${styles.plaqueDesc}`}>{storyDescription}</p>
              </div>

              <div className={`moment-story-actions ${styles.plaqueActions}`}>
                {current.kind === "promotion" ? (
                  <Link className={`moment-story-primary-btn ${styles.ctaPrimary}`} href={current.href}>
                    <span>{current.actionLabel}</span>
                    <ArrowUpRightIcon />
                  </Link>
                ) : (
                  <>
                    <a
                      className={`moment-story-primary-btn ${styles.ctaPrimary}`}
                      href={current.bilibiliUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <PlayIcon />
                      <span>观看原片</span>
                    </a>
                    {current.videoSrc && !videoUnavailable ? (
                      <button
                        type="button"
                        className={`moment-story-secondary-btn ${styles.ctaSecondary}`}
                        onClick={toggleCurrentClip}
                        aria-label={
                          playbackRequested && !paused
                            ? `暂停当前片段：${current.shortTitle}`
                            : `播放当前片段：${current.shortTitle}`
                        }
                      >
                        <span>{playbackRequested && !paused ? "暂停片段" : "播放片段"}</span>
                      </button>
                    ) : null}
                  </>
                )}
              </div>
            </div>
          </aside>

          <div className={styles.posterShowcase}>
            <div
              className={`moment-replay-stage ${styles.posterFrame}`}
              style={{
                "--moment-focus-desktop": current.focus.desktop,
                "--moment-focus-mobile": current.focus.mobile,
              } as CSSProperties}
            >
              {current.kind === "promotion" ? <Link className={`moment-promotion-link ${styles.posterLink}`} href={current.href} aria-label={`${current.shortTitle}：${current.actionLabel}`}>
                <Image
                  key={current.id}
                  className={`moment-replay-image ${styles.posterMedia}`}
                  src={current.imageSrc}
                  alt={current.shortTitle}
                  fill
                  sizes="(max-width: 760px) calc(100vw - 36px), (max-width: 1200px) 45vw, 640px"
                  preload
                />
              </Link> : (
                <video
                  ref={videoRef}
                  key={current.videoId}
                  className={`moment-replay-image is-video ${styles.posterMedia}`}
                  src={playbackRequested ? getMediaSource(current.videoSrc, videoRouteIndex) : undefined}
                  poster={current.posterSrc}
                  muted
                  autoPlay={playbackRequested && !reduceMotion}
                  playsInline
                  preload={playbackRequested ? "metadata" : "none"}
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
                  onEnded={showNextPoster}
                />
              )}
              {current.kind === "moment" && <>
                <div className="moment-replay-shade" aria-hidden="true" />
                <div className="moment-stage-actions">
                  {!playbackRequested ? <button
                    className="moment-video-play"
                    type="button"
                    onClick={() => playMoment(activeIndex)}
                    aria-label={`播放当前片段：${current.shortTitle}`}
                  >
                    <PlayIcon />
                    <span>播放片段</span>
                  </button> : null}
                  <a className="moment-watch-button" href={current.bilibiliUrl} target="_blank" rel="noopener noreferrer">
                    <PlayIcon />
                    观看原片
                  </a>
                </div>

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
              </>}
            </div>
          </div>
        </div>

        <footer className={`moment-replay-footer ${styles.exhibitionFooter}`}>
          <div className={`moment-replay-controls ${styles.controls}`}>
            <button type="button" className={styles.navButton} onClick={() => playMoment(activeIndex - 1)} aria-label="查看上一项">
              <ArrowLeftIcon />
            </button>
            <div className={`moment-replay-dots ${styles.dots}`} aria-label="选择轮播内容">
              {items.map((item, index) => (
                <button
                  key={item.kind === "moment" ? item.videoId : item.id}
                  type="button"
                  className={`${styles.dot}${index === activeIndex ? ` is-active ${styles.dotActive}` : ""}`}
                  onClick={() => playMoment(index)}
                  aria-label={`查看第 ${index + 1} 项：${item.kind === "moment" ? item.personName : item.shortTitle}`}
                  aria-current={index === activeIndex ? "true" : undefined}
                />
              ))}
            </div>
            <button type="button" className={styles.navButton} onClick={() => playMoment(activeIndex + 1)} aria-label="查看下一项">
              <ArrowLeftIcon className="is-next" />
            </button>
          </div>
        </footer>
      </div>
    </section>
  );
}
