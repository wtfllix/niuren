"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useState, type CSSProperties } from "react";
import { ChevronsDown } from "lucide-react";
import { ROUTE_TRANSITION_PROGRESS_EVENT } from "@/components/route-transition/route-transition-host";

type TransitionProgressDetail = {
  active?: boolean;
  progress?: number;
};

export function HomeJourneyEntry() {
  const [transitionOpacity, setTransitionOpacity] = useState(1);
  const [hasScrolled, setHasScrolled] = useState(false);

  useEffect(() => {
    const updateScrollState = () => {
      setHasScrolled(window.scrollY > 12);
    };
    const handleTransitionProgress = (event: Event) => {
      const detail = (event as CustomEvent<TransitionProgressDetail>).detail;
      if (!detail || !detail.active || !detail.progress || detail.progress <= 0.005) {
        setTransitionOpacity(1);
        return;
      }
      setTransitionOpacity(Math.max(0, Number((1 - detail.progress * 4.5).toFixed(3))));
    };

    updateScrollState();
    window.addEventListener("scroll", updateScrollState, { passive: true });
    window.addEventListener(ROUTE_TRANSITION_PROGRESS_EVENT, handleTransitionProgress);
    return () => {
      window.removeEventListener("scroll", updateScrollState);
      window.removeEventListener(ROUTE_TRANSITION_PROGRESS_EVENT, handleTransitionProgress);
    };
  }, []);

  const guideStyle = {
    "--guide-rt-opacity": transitionOpacity,
  } as CSSProperties;

  return (
    <section className="home-meadow-footer" aria-label="跟着牛崽，继续出发，向下滚动开启户外回忆">
      <div className="home-meadow-footer-art" aria-hidden="true">
        <Image
          src="/images/home-meadow-footer.webp"
          alt=""
          fill
          sizes="100vw"
          priority
          className="home-meadow-footer-image"
        />
      </div>

      <Link
        href="/journey"
        className="home-journey-entry-link"
        data-scrolled={hasScrolled ? "true" : "false"}
        data-transitioning={transitionOpacity < 0.99 ? "true" : "false"}
        style={guideStyle}
      >
        <span className="home-guide-calf" aria-hidden="true">
          <Image
            src="/images/say-note-cow.png"
            alt=""
            width={96}
            height={72}
            sizes="96px"
          />
        </span>

        <span className="home-guide-cue">
          <span className="home-journey-entry-label">跟着牛崽，继续出发</span>
          <span className="home-guide-subtitle">向下滚动 · 开启户外回忆</span>
          <span className="home-guide-trail" aria-hidden="true">
            <span className="home-guide-dot" />
            <span className="home-guide-dot" />
            <span className="home-guide-dot" />
            <span className="home-journey-entry-arrow">
              <ChevronsDown size={19} strokeWidth={2.4} />
            </span>
          </span>
        </span>
      </Link>
    </section>
  );
}
