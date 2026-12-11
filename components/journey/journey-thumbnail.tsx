"use client";

import Image from "next/image";
import { useState } from "react";
import type { JourneyEventArtwork } from "@/lib/journey-artworks";

export function JourneyThumbnail({ artwork, photo, sizes, fallback }: {
  artwork?: JourneyEventArtwork;
  photo: string;
  sizes: string;
  fallback: React.ReactNode;
}) {
  const [failed, setFailed] = useState<string[]>([]);
  const source = [artwork?.thumbnailImage, artwork?.sceneImage, photo].find(path => path && !failed.includes(path));
  if (!source) return fallback;
  return <Image
    key={source}
    src={source}
    alt=""
    fill
    sizes={sizes}
    style={{ objectPosition: artwork?.thumbnailPosition ?? "center center" }}
    onError={() => setFailed(previous => [...previous, source])}
  />;
}
