"use client";

import Image from "next/image";
import { useMemo } from "react";
import { Clapperboard } from "lucide-react";
import { ArrowUpRightIcon, PlayIcon } from "@/components/icons";
import { formatDate } from "@/lib/format";
import { sortEventVideos } from "@/lib/journey-helpers";
import type { Video } from "@/lib/types";

type JourneyVideoListProps = {
  eventId: string;
  videos: readonly Video[];
  manualOrder?: boolean;
  variant?: "journey" | "modal";
};

export function JourneyVideoList({
  eventId,
  videos,
  variant = "journey",
  manualOrder = false,
}: JourneyVideoListProps) {
  const sortedVideos = useMemo(() => manualOrder ? videos : sortEventVideos(videos), [manualOrder, videos]);

  if (variant === "modal") {
    return (
      <section className="person-modal-videos" aria-labelledby={`event-videos-${eventId}`}>
        <header className="person-modal-video-heading">
          <div>
            <h3 id={`event-videos-${eventId}`}>这次行程的影像</h3>
          </div>
        </header>
        {sortedVideos.length ? (
          <ol className="person-modal-video-list">
            {sortedVideos.map((video, index) => (
              <li key={video.id}>
                <div className="person-modal-video-cover">
                  {video.coverImage ? (
                    <Image src={video.coverImage} alt={`${video.title}封面`} fill sizes="120px" />
                  ) : (
                    <span>{String(index + 1).padStart(2, "0")}</span>
                  )}
                </div>
                <div>
                  <p className="person-modal-video-date">
                    {formatDate(video.date)}
                    {video.sourceLabel ? ` · ${video.sourceLabel}` : ""}
                  </p>
                  <h4>{video.title}</h4>
                  {video.description ? <p>{video.description}</p> : null}
                  <a href={video.bilibiliUrl} target="_blank" rel="noopener noreferrer">
                    <PlayIcon />
                    <span>去 B 站考古</span>
                    <ArrowUpRightIcon />
                  </a>
                </div>
              </li>
            ))}
          </ol>
        ) : (
          <div className="person-modal-empty">这次行程的影像仍在整理中。</div>
        )}
      </section>
    );
  }

  return (
    <section
      className="journey-archive-col journey-video-archive"
      aria-labelledby={`journey-videos-${eventId}`}
    >
      <header className="journey-col-head">
        <h3 id={`journey-videos-${eventId}`} className="journey-archive-title-brush">
          <Clapperboard size={16} strokeWidth={2.1} aria-hidden="true" />
          <span>这次行程的影像</span>
        </h3>
        <span className="journey-col-meta">
          {sortedVideos.length ? `${sortedVideos.length} 段` : "整理中"}
        </span>
      </header>

      <div className="journey-col-scroll">
        {sortedVideos.length ? (
          <ol className="journey-video-list">
            {sortedVideos.map((video, index) => (
              <li key={video.id} className="journey-video-item">
                <a
                  href={video.bilibiliUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="journey-video-link"
                  title={video.title}
                >
                  <span className="journey-video-cover">
                    {video.coverImage ? (
                      <Image
                        src={video.coverImage}
                        alt={`${video.title}封面`}
                        fill
                        sizes="136px"
                      />
                    ) : (
                      <span className="journey-video-cover-fallback">
                        {String(index + 1).padStart(2, "0")}
                      </span>
                    )}
                    <span className="journey-video-play-center" aria-hidden="true">
                      <PlayIcon />
                    </span>
                  </span>

                  <span className="journey-video-body">
                    <strong className="journey-video-title">{video.title}</strong>
                    <span className="journey-video-cta">
                      <span>{video.sourceLabel ?? "Bilibili"}</span>
                      <span aria-hidden="true">·</span>
                      <span>去考古</span>
                      <ArrowUpRightIcon />
                    </span>
                  </span>
                </a>
              </li>
            ))}
          </ol>
        ) : (
          <div className="journey-col-empty">
            <p>这次行程的影像仍在整理中，待收录后会第一时间归档于此。</p>
          </div>
        )}
      </div>
    </section>
  );
}
