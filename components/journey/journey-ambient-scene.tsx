"use client";

import { useEffect, useMemo, useState } from "react";
import { getJourneyAmbientConfig } from "@/lib/journey-ambient";

type Props = {
  preset?: string;
  intensity?: number;
  children: React.ReactNode;
};

export function JourneyAmbientScene({ preset, intensity, children }: Props) {
  const config = getJourneyAmbientConfig(preset, intensity);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [pageVisible, setPageVisible] = useState(true);
  const [mobile, setMobile] = useState(false);

  useEffect(() => {
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const narrow = window.matchMedia("(max-width: 760px)");
    const sync = () => {
      setReducedMotion(motion.matches);
      setMobile(narrow.matches);
    };
    const visibility = () => setPageVisible(document.visibilityState === "visible");
    sync();
    visibility();
    motion.addEventListener("change", sync);
    narrow.addEventListener("change", sync);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      motion.removeEventListener("change", sync);
      narrow.removeEventListener("change", sync);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, []);

  const particleCount = mobile ? config.mobileParticleCount : config.particleCount;
  const particles = useMemo(() => Array.from({ length: particleCount }, (_, index) => index), [particleCount]);
  const active = pageVisible && !reducedMotion && config.id !== "none";

  return (
    <div
      className={`journey-ambient-scene journey-ambient-${config.id}${active ? " is-active" : ""}`}
      style={{ "--ambient-color": config.particleColor, "--ambient-intensity": config.intensity } as React.CSSProperties}
    >
      {children}
      {config.light ? <span className="journey-ambient-light" aria-hidden="true" /> : null}
      <span className="journey-ambient-particles" aria-hidden="true">
        {particles.map((index) => <i key={index} style={{ "--ambient-index": index } as React.CSSProperties} />)}
      </span>
    </div>
  );
}
