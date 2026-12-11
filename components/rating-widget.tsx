"use client";

import { useEffect, useState } from "react";
import { emptyRatingSummary, type RatingSummary } from "@/lib/rating-types";
import type { InteractionReward } from "@/lib/interaction-rewards";
import { notifyPointReward } from "@/lib/point-feedback";
import { useCommunityEnabled } from "@/lib/use-community-status";

type RatingResponse = {
  enabled?: boolean;
  error?: string;
  rating?: RatingSummary;
  reward?: InteractionReward;
  unlockedHonor?: { id: string; label: string } | null;
};

type RatingControlProps = {
  targetId: string;
  endpoint: string;
  label: string;
  ariaLabel: string;
  showAverage?: boolean;
  communityCta?: boolean;
  starVariant?: "solid" | "outline";
};

function RatingControl({
  targetId,
  endpoint,
  label,
  ariaLabel,
  showAverage = false,
  communityCta = false,
  starVariant = "solid",
}: RatingControlProps) {
  const [rating, setRating] = useState(() => emptyRatingSummary(targetId));
  const [hoveredScore, setHoveredScore] = useState(0);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [enabled, setEnabled] = useState(true);
  const [message, setMessage] = useState("");
  const [unlockMessage, setUnlockMessage] = useState("");
  // 小牛书入口与全站导航同一开关：社区未配置/未就绪时不展示，避免死链。
  const communityEnabled = useCommunityEnabled();

  useEffect(() => {
    const controller = new AbortController();
    void fetch(endpoint, {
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
  }, [endpoint]);

  const submitRating = async (score: number) => {
    if (!enabled || saving) return;
    setSaving(true);
    setMessage("");
    setUnlockMessage("");
    try {
      const response = await fetch(endpoint, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ score }),
      });
      const result = await response.json() as RatingResponse;
      if (!response.ok || !result.rating) throw new Error(result.error ?? "默契评分保存失败");
      setRating(result.rating);
      if (showAverage) notifyPointReward(result.reward, "评分成功，");
      if (result.unlockedHonor) setUnlockMessage(`已解锁活动贴纸「${result.unlockedHonor.label}」`);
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
      aria-label={ariaLabel}
      aria-busy={loading || saving}
      title={enabled ? "为这组互动的默契感打分" : message}
    >
      <p className="rating-widget-label">{label}</p>
      <div className="rating-stars-row">
        <div className="rating-stars" onMouseLeave={() => setHoveredScore(0)}>
          {[1, 2, 3, 4, 5].map((score) => {
            const isActive = score <= highlightedScore;
            return (
              <button
                type="button"
                key={score}
                disabled={loading || saving || !enabled}
                className={`${isActive ? "is-active" : ""}${starVariant === "outline" ? " is-outline-star" : ""}`.trim()}
                aria-label={`${score} 星`}
                aria-pressed={rating.viewerScore === score}
                onMouseEnter={() => setHoveredScore(score)}
                onFocus={() => setHoveredScore(score)}
                onBlur={() => setHoveredScore(0)}
                onClick={() => void submitRating(score)}
              >
                {starVariant === "outline" ? (
                  <svg
                    className="rating-star-svg"
                    viewBox="0 0 24 24"
                    width="20"
                    height="20"
                    aria-hidden="true"
                  >
                    <path
                      d="M12 2.4l2.92 5.92 6.53.95-4.73 4.61 1.12 6.51L12 17.32 6.16 20.39l1.12-6.51-4.73-4.61 6.53-.95L12 2.4z"
                      fill={isActive ? "currentColor" : "none"}
                      stroke="currentColor"
                      strokeWidth="1.8"
                      strokeLinejoin="round"
                    />
                  </svg>
                ) : (
                  "★"
                )}
              </button>
            );
          })}
        </div>
        {communityCta && communityEnabled ? (
          <a className="rating-community-cta" href="/community">来小牛书投稿你的回忆吧！</a>
        ) : null}
      </div>
      {showAverage ? (
        <div className="rating-widget-summary">
          <span>平均得分 <strong>{!loading && enabled && rating.count ? rating.average.toFixed(1) : "—"}</strong> / 5</span>
          <span>评分人数 <strong>{!loading && enabled ? rating.count : "—"}</strong> 人</span>
        </div>
      ) : null}
      {unlockMessage ? <p className="rating-widget-unlock" role="status">{unlockMessage}</p> : null}
      <p className="sr-only" role="status">
        {loading ? "正在读取默契评分…" : message || (rating.viewerScore ? `你给这组互动评了 ${rating.viewerScore} 星，再次点击可以修改` : "点击星星为互动默契打分")}
      </p>
    </section>
  );
}

export function RatingWidget({ personId, personName }: { personId: string; personName: string }) {
  return <RatingControl
    targetId={personId}
    endpoint={`/api/v1/people/${encodeURIComponent(personId)}/rating`}
    label="与牛人的互动默契"
    ariaLabel={`为牛人与${personName}的互动默契评分`}
  />;
}

export function EventRatingWidget({
  eventId,
  eventTitle,
  starVariant = "solid",
}: {
  eventId: string;
  eventTitle: string;
  starVariant?: "solid" | "outline";
}) {
  return <RatingControl
    targetId={eventId}
    endpoint={`/api/v1/events/${encodeURIComponent(eventId)}/rating`}
    label="给这次行程打分"
    ariaLabel={`为行程“${eventTitle}”评分`}
    showAverage
    communityCta
    starVariant={starVariant}
  />;
}
