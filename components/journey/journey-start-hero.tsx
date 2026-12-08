import Link from "next/link";
import { ArrowLeft } from "lucide-react";

export function JourneyStartHero() {
  return (
    <section className="journey-entrance" aria-labelledby="journey-title">
      <h1 id="journey-title" className="sr-only">
        户外回忆世界
      </h1>

      <div className="journey-entrance-bar">
        <Link href="/" className="journey-back-link">
          <ArrowLeft size={14} aria-hidden="true" />
          <span>返回牛棚</span>
        </Link>
      </div>

      {/* 连续道路起点：承接首页草地出口，小车直接入场并连接第一个路线节点 */}
      <div className="journey-entrance-road journey-parallax-layer is-road">
        <svg
          role="img"
          aria-label="户外旅程小车入场道路"
          viewBox="0 0 420 110"
          preserveAspectRatio="none"
        >
          <path
            data-journey-segment
            data-journey-order="0"
            className="moment-intro-line-progress journey-entrance-path"
            pathLength="1"
            d="M 210 2 C 210 38, 174 58, 224 78 C 258 92, 240 100, 214 108"
          />
        </svg>
      </div>
    </section>
  );
}
