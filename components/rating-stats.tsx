"use client";

import Image from "next/image";
import { useCallback, useEffect, useMemo, useState } from "react";
import { TimelineEventModal } from "@/components/timeline-event-modal";
import { emptyRatingSummary, type RatingStatsResponse, type RatingSummary } from "@/lib/rating-types";
import type { ResolvedTimelineEvent } from "@/lib/timeline-events";

export function RatingStats({ events }: { events: ResolvedTimelineEvent[] }) {
  const [ratings, setRatings] = useState<RatingSummary[]>(() => events.map((event) => emptyRatingSummary(event.id)));
  const [loading, setLoading] = useState(true);
  const [enabled, setEnabled] = useState(true);
  const [selectedEvent, setSelectedEvent] = useState<ResolvedTimelineEvent | null>(null);
  const closeEvent = useCallback(() => setSelectedEvent(null), []);

  useEffect(() => {
    const controller = new AbortController();
    void fetch("/api/v1/event-ratings", { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        const result = await response.json() as RatingStatsResponse;
        if (!response.ok || !result.enabled) {
          setEnabled(false);
          return;
        }
        setRatings(result.ratings);
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
        setEnabled(false);
      })
      .finally(() => setLoading(false));
    return () => controller.abort();
  }, []);

  const entries = useMemo(() => {
    const byId = new Map(ratings.map((rating) => [rating.personId, rating]));
    return events.map((event) => ({
      event,
      rating: byId.get(event.id) ?? emptyRatingSummary(event.id),
    })).sort((left, right) => (
      right.rating.average - left.rating.average
      || right.rating.count - left.rating.count
      || left.event.date.localeCompare(right.event.date)
    ));
  }, [events, ratings]);

  return (
    <>
      <div className="rating-stats-list" aria-busy={loading}>
        {!enabled ? <p className="rating-stats-notice">行程评分尚未开放，配置数据库后会自动显示。</p> : null}
        {entries.map(({ event, rating }, index) => (
          <article className="rating-stats-card" key={event.id}>
            <button
              className="rating-stats-open"
              type="button"
              aria-label={`查看行程“${event.title}”`}
              onClick={() => setSelectedEvent(event)}
            />
            <span className="rating-stats-rank">{String(index + 1).padStart(2, "0")}</span>
            <div className="rating-stats-photo">
              <Image src={event.timelinePhoto} alt={`${event.title}现场照片`} fill sizes="100px" />
            </div>
            <div className="rating-stats-person">
              <h2>{event.title}</h2>
              <div className="rating-stats-stars" aria-label={`行程平均评分 ${rating.average.toFixed(1)} 星`}>
                {[1, 2, 3, 4, 5].map((star) => <span className={star <= Math.round(rating.average) ? "is-active" : ""} key={star}>★</span>)}
              </div>
              <p>{rating.count ? `${rating.count} 人参与` : "暂无评分"} · 点击查看行程</p>
            </div>
            <div className="rating-stats-score">
              <strong>{rating.count ? rating.average.toFixed(1) : "—"}</strong>
              <span>平均评分</span>
            </div>
            <div className="rating-distribution">
              {[5, 4, 3, 2, 1].map((star) => {
                const count = rating.distribution[star - 1];
                const percentage = rating.count ? Math.round((count / rating.count) * 100) : 0;
                return (
                  <div key={star}>
                    <span>{star}★</span>
                    <i><b style={{ width: `${percentage}%` }} /></i>
                    <em>{percentage}%</em>
                  </div>
                );
              })}
            </div>
          </article>
        ))}
      </div>
      {selectedEvent ? <TimelineEventModal event={selectedEvent} onClose={closeEvent} /> : null}
    </>
  );
}
