"use client";

import { useState } from "react";
import { ArrowUpRight, Film } from "lucide-react";
import {
  formatDurationSeconds,
  formatPlatformLabel,
  type CinemaPublicClip,
} from "@/lib/cinema/types";

export function CinemaClipCard({
  clip,
  showGameName = false,
}: {
  clip: CinemaPublicClip;
  showGameName?: boolean;
}) {
  const [imageError, setImageError] = useState(false);
  const durationLabel = formatDurationSeconds(clip.durationSeconds);
  const platformLabel = formatPlatformLabel(clip.platform);
  const showImage = Boolean(clip.coverUrl) && !imageError;

  return (
    <a
      className="cinema-clip-card"
      href={clip.sourceUrl}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`${clip.title}（前往${platformLabel}观看）`}
    >
      <div className="cinema-clip-cover">
        {showImage ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={clip.coverUrl!}
            alt={clip.title}
            loading="lazy"
            decoding="async"
            onError={() => setImageError(true)}
          />
        ) : (
          <div className="cinema-cover-fallback" aria-hidden="true">
            <Film size={24} strokeWidth={1.7} />
            <span>{clip.gameName}</span>
          </div>
        )}
        {clip.part > 1 ? <span className="cinema-clip-part">P{clip.part}</span> : null}
        {durationLabel ? <span className="cinema-clip-duration">{durationLabel}</span> : null}
      </div>

      <div className="cinema-clip-body">
        <h3 className="cinema-clip-title" title={clip.title}>{clip.title}</h3>
        <div className="cinema-clip-meta">
          {showGameName ? <span className="cinema-clip-game-tag">{clip.gameName}</span> : null}
          {clip.author ? <span>UP：{clip.author}</span> : null}
          {clip.liveDate ? <span>直播 {clip.liveDate}</span> : null}
        </div>
        <div className="cinema-clip-foot">
          <span className="cinema-clip-platform">{platformLabel}</span>
          <span className="cinema-clip-ext">
            <span>前往 B 站观看</span>
            <ArrowUpRight size={14} strokeWidth={2.2} aria-hidden="true" />
          </span>
        </div>
      </div>
    </a>
  );
}
