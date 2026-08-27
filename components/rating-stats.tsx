"use client";

import Image from "next/image";
import { useCallback, useEffect, useMemo, useState } from "react";
import { PersonCommentsDialog } from "@/components/person-comments-dialog";
import { emptyRatingSummary, type RatingStatsResponse, type RatingSummary } from "@/lib/rating-types";
import type { PersonSummary } from "@/lib/types";

export function RatingStats({ people }: { people: PersonSummary[] }) {
  const [ratings, setRatings] = useState<RatingSummary[]>(() => people.map((person) => emptyRatingSummary(person.id)));
  const [loading, setLoading] = useState(true);
  const [enabled, setEnabled] = useState(true);
  const [selectedPerson, setSelectedPerson] = useState<PersonSummary | null>(null);
  const closeComments = useCallback(() => setSelectedPerson(null), []);

  useEffect(() => {
    const controller = new AbortController();
    void fetch("/api/v1/ratings", { cache: "no-store", signal: controller.signal })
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
    return people.map((person) => ({
      person,
      rating: byId.get(person.id) ?? emptyRatingSummary(person.id),
    })).sort((left, right) => (
      right.rating.average - left.rating.average
      || right.rating.count - left.rating.count
      || left.person.firstSeen.localeCompare(right.person.firstSeen)
    ));
  }, [people, ratings]);

  return (
    <>
      <div className="rating-stats-list" aria-busy={loading}>
        {!enabled ? <p className="rating-stats-notice">互动默契评分尚未开放，配置数据库后会自动显示。</p> : null}
        {entries.map(({ person, rating }, index) => (
          <article className="rating-stats-card" key={person.id}>
            <button
              className="rating-stats-open"
              type="button"
              aria-label={`查看${person.name}的留言`}
              onClick={() => setSelectedPerson(person)}
            />
            <span className="rating-stats-rank">{String(index + 1).padStart(2, "0")}</span>
            <div className="rating-stats-photo">
              {person.coverImage ? (
                <Image src={person.coverImage} alt={`${person.name}的照片`} fill sizes="100px" />
              ) : <span>暂无照片</span>}
            </div>
            <div className="rating-stats-person">
              <h2>{person.name}</h2>
              <div className="rating-stats-stars" aria-label={`平均默契 ${rating.average.toFixed(1)} 星`}>
                {[1, 2, 3, 4, 5].map((star) => <span className={star <= Math.round(rating.average) ? "is-active" : ""} key={star}>★</span>)}
              </div>
              <p>{rating.count ? `${rating.count} 人参与` : "暂无评分"} · 点击查看留言</p>
            </div>
            <div className="rating-stats-score">
              <strong>{rating.count ? rating.average.toFixed(1) : "—"}</strong>
              <span>平均默契</span>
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
      {selectedPerson ? <PersonCommentsDialog person={selectedPerson} onClose={closeComments} /> : null}
    </>
  );
}
