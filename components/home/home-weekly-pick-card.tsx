"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, Play, Sparkles } from "lucide-react";
import {
  getBeijingWeekKey,
  getNextBeijingMondayMs,
  type WeeklyPickResult,
} from "@/lib/weekly-pick";
import styles from "./home-weekly-pick-card.module.css";

const MIN_RETRY_DELAY_MS = 5_000;
const MAX_RETRY_DELAY_MS = 60_000;
const SWITCH_BUFFER_MS = 1_500;
const MAX_TIMEOUT_MS = 2_147_483_647;

type WeeklyPickApiPayload = {
  pick?: WeeklyPickResult | null;
  serverNowMs?: number;
  nextSwitchAtMs?: number;
};

export function HomeWeeklyPickCard({
  initialPick,
}: {
  initialPick: WeeklyPickResult | null;
}) {
  const [pick, setPick] = useState<WeeklyPickResult | null>(initialPick);
  const pickRef = useRef<WeeklyPickResult | null>(initialPick);
  const serverOffsetMsRef = useRef(0);
  const nextSwitchAtMsRef = useRef(getNextBeijingMondayMs(new Date()));
  const inFlightRef = useRef(false);
  const retryDelayMsRef = useRef(MIN_RETRY_DELAY_MS);
  const nextAllowedFetchAtRef = useRef(0);

  useEffect(() => {
    let active = true;
    let timerId: number | null = null;
    let controller: AbortController | null = null;

    const clearTimer = () => {
      if (timerId !== null) {
        window.clearTimeout(timerId);
        timerId = null;
      }
    };

    const estimatedServerNow = () => Date.now() + serverOffsetMsRef.current;

    const scheduleTimer = (delayMs: number) => {
      clearTimer();
      if (!active) return;
      const clamped = Math.min(MAX_TIMEOUT_MS, Math.max(1_000, Math.round(delayMs)));
      timerId = window.setTimeout(() => {
        timerId = null;
        void checkAndRefresh();
      }, clamped);
    };

    const scheduleNextBoundary = () => {
      const serverNow = estimatedServerNow();
      const targetMs = Math.max(nextSwitchAtMsRef.current, getNextBeijingMondayMs(new Date(serverNow)));
      nextSwitchAtMsRef.current = targetMs;
      scheduleTimer(targetMs - serverNow + SWITCH_BUFFER_MS);
    };

    async function refreshFromApi() {
      if (!active || inFlightRef.current) return;
      const nowMs = Date.now();
      if (nowMs < nextAllowedFetchAtRef.current) {
        scheduleTimer(nextAllowedFetchAtRef.current - nowMs);
        return;
      }

      inFlightRef.current = true;
      controller?.abort();
      const currentController = new AbortController();
      controller = currentController;

      try {
        const response = await fetch("/api/v1/weekly-pick", {
          cache: "no-store",
          signal: currentController.signal,
        });
        if (!response.ok) {
          throw new Error(`HTTP ${response.status}`);
        }
        const data = (await response.json()) as WeeklyPickApiPayload;
        if (!active || currentController.signal.aborted) return;

        if (typeof data.serverNowMs === "number" && Number.isFinite(data.serverNowMs)) {
          serverOffsetMsRef.current = data.serverNowMs - Date.now();
        }
        if (typeof data.nextSwitchAtMs === "number" && Number.isFinite(data.nextSwitchAtMs)) {
          nextSwitchAtMsRef.current = data.nextSwitchAtMs;
        } else {
          nextSwitchAtMsRef.current = getNextBeijingMondayMs(new Date(estimatedServerNow()));
        }

        const nextPick = data.pick ?? null;
        const currentPick = pickRef.current;
        const changed =
          nextPick !== null &&
          (currentPick === null ||
            nextPick.weekKey !== currentPick.weekKey ||
            nextPick.video.id !== currentPick.video.id);

        if (changed) {
          pickRef.current = nextPick;
          setPick(nextPick);
        }

        // Reset backoff and schedule next switch strictly according to server time.
        retryDelayMsRef.current = MIN_RETRY_DELAY_MS;
        nextAllowedFetchAtRef.current = Date.now() + MIN_RETRY_DELAY_MS;
        scheduleNextBoundary();
      } catch (error) {
        if (!active || (error instanceof DOMException && error.name === "AbortError")) return;
        const backoff = retryDelayMsRef.current;
        retryDelayMsRef.current = Math.min(MAX_RETRY_DELAY_MS, backoff * 2);
        nextAllowedFetchAtRef.current = Date.now() + backoff;
        scheduleTimer(backoff);
      } finally {
        if (controller === currentController) {
          controller = null;
        }
        inFlightRef.current = false;
      }
    }

    async function checkAndRefresh() {
      if (!active) return;
      const serverNow = estimatedServerNow();
      const expectedWeekKey = getBeijingWeekKey(new Date(serverNow));
      const currentPick = pickRef.current;
      const pastBoundary = serverNow >= nextSwitchAtMsRef.current;

      if (!currentPick || currentPick.weekKey !== expectedWeekKey || pastBoundary) {
        await refreshFromApi();
      } else {
        scheduleNextBoundary();
      }
    }

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        void checkAndRefresh();
      }
    };

    const onFocus = () => {
      void checkAndRefresh();
    };

    const onPageShow = () => {
      void checkAndRefresh();
    };

    void checkAndRefresh();
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("focus", onFocus);
    window.addEventListener("pageshow", onPageShow);

    return () => {
      active = false;
      clearTimer();
      controller?.abort();
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("pageshow", onPageShow);
    };
  }, []);

  return (
    <section
      className={`home-dash-card home-dash-weekly ${styles.weeklyFrame}`}
      aria-labelledby="home-weekly-title"
    >
      <header className="home-dash-section-head">
        <div>
          <h2 id="home-weekly-title">本周推荐</h2>
          <p className="home-dash-section-sub">每周一 00:00 全站换新</p>
        </div>
        <span className="home-dash-head-badge is-honey" aria-hidden="true">
          <Sparkles size={15} />
        </span>
      </header>

      {pick ? (
        <a
          href={pick.video.bilibiliUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="home-weekly-card"
          data-weekly-pick-week={pick.weekKey}
          data-weekly-pick-id={pick.video.id}
        >
          <span className="home-weekly-cover">
            <Image
              src={pick.video.coverImage}
              alt=""
              fill
              sizes="(max-width: 820px) 100vw, 340px"
            />
            <span className="home-weekly-play-pill" aria-hidden="true">
              <Play size={14} fill="currentColor" />
              <span>去观看</span>
            </span>
          </span>

          <span className="home-weekly-body">
            <strong className="home-weekly-title">{pick.video.title}</strong>
            <span className="home-weekly-meta">
              <time dateTime={pick.video.date}>{pick.video.date.replaceAll("-", ".")}</time>
              <span className="home-weekly-link-hint">
                {pick.video.sourceLabel || "Bilibili"}
                <ArrowUpRight size={13} aria-hidden="true" />
              </span>
            </span>
          </span>
        </a>
      ) : (
        <p className="home-dash-empty">本周暂无可推荐的视频。</p>
      )}
    </section>
  );
}
