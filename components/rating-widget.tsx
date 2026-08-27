"use client";

import { useEffect, useState } from "react";
import { emptyRatingSummary, type RatingSummary } from "@/lib/rating-types";

type RatingResponse = {
  enabled?: boolean;
  error?: string;
  rating?: RatingSummary;
};

export function RatingWidget({ personId, personName }: { personId: string; personName: string }) {
  const [rating, setRating] = useState(() => emptyRatingSummary(personId));
  const [hoveredScore, setHoveredScore] = useState(0);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [enabled, setEnabled] = useState(true);
  const [message, setMessage] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    void fetch(`/api/v1/people/${encodeURIComponent(personId)}/rating`, {
      cache: "no-store",
      signal: controller.signal,
    }).then(async (response) => {
      const result = await response.json() as RatingResponse;
      if (!response.ok || !result.enabled || !result.rating) {
        setEnabled(false);
        setMessage(result.error ?? "互动默契评分暂未开放");
        return;
      }
      setRating(result.rating);
    }).catch((error: unknown) => {
      if (error instanceof DOMException && error.name === "AbortError") return;
      setEnabled(false);
      setMessage("互动默契评分暂时不可用");
    }).finally(() => setLoading(false));
    return () => controller.abort();
  }, [personId]);

  const submitRating = async (score: number) => {
    if (!enabled || saving) return;
    setSaving(true);
    setMessage("");
    try {
      const response = await fetch(`/api/v1/people/${encodeURIComponent(personId)}/rating`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ score }),
      });
      const result = await response.json() as RatingResponse;
      if (!response.ok || !result.rating) throw new Error(result.error ?? "默契评分保存失败");
      setRating(result.rating);
      setMessage("默契评分已保存");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "默契评分保存失败");
    } finally {
      setSaving(false);
    }
  };

  const highlightedScore = hoveredScore || rating.viewerScore || 0;

  return (
    <section
      className="rating-widget"
      aria-label={`为牛人与${personName}的互动默契评分`}
      aria-busy={loading || saving}
      title={enabled ? "为这组互动的默契感打分" : message}
    >
      <p className="rating-widget-label">与牛人的互动默契</p>
      <div className="rating-stars" onMouseLeave={() => setHoveredScore(0)}>
        {[1, 2, 3, 4, 5].map((score) => (
          <button
            type="button"
            key={score}
            disabled={loading || saving || !enabled}
            className={score <= highlightedScore ? "is-active" : ""}
            aria-label={`${score} 星`}
            aria-pressed={rating.viewerScore === score}
            onMouseEnter={() => setHoveredScore(score)}
            onFocus={() => setHoveredScore(score)}
            onBlur={() => setHoveredScore(0)}
            onClick={() => void submitRating(score)}
          >
            ★
          </button>
        ))}
      </div>
      <p className="sr-only" role="status">
        {loading ? "正在读取默契评分…" : message || (rating.viewerScore ? `你给这组互动评了 ${rating.viewerScore} 星，再次点击可以修改` : "点击星星为互动默契打分")}
      </p>
    </section>
  );
}
