"use client";

import Link from "next/link";
import { useState } from "react";
import { Film } from "lucide-react";
import type { CinemaPublicGame } from "@/lib/cinema/types";

export function CinemaGameCard({ game }: { game: CinemaPublicGame }) {
  const [imageError, setImageError] = useState(false);
  const showImage = Boolean(game.coverUrl) && !imageError;

  return (
    <Link
      href={`/cinema/game/${game.slug}`}
      className="cinema-game-card"
      aria-label={`${game.name}，共 ${game.publishedClipCount} 条已发布切片`}
    >
      <div className="cinema-game-cover">
        {showImage ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={game.coverUrl!}
            alt={game.name}
            loading="lazy"
            decoding="async"
            onError={() => setImageError(true)}
          />
        ) : (
          <div className="cinema-cover-fallback" aria-hidden="true">
            <Film size={28} strokeWidth={1.6} />
            <span>{game.name}</span>
          </div>
        )}
      </div>
      <div className="cinema-game-meta">
        <span className="cinema-game-name" title={game.name}>{game.name}</span>
        <span className="cinema-game-count">{game.publishedClipCount} 条切片</span>
      </div>
    </Link>
  );
}
