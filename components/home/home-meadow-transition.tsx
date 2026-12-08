import Image from "next/image";

export function HomeMeadowTransition() {
  return (
    <section className="home-meadow-transition" aria-label="前往户外路线图过渡区">
      <div className="home-meadow-inner">
        <div className="home-meadow-scene" aria-hidden="true">
          <svg
            className="home-meadow-hills"
            viewBox="0 0 1200 132"
            preserveAspectRatio="none"
          >
            <path
              d="M0 94 C 190 42, 390 120, 620 76 C 840 36, 1020 96, 1200 62 L 1200 132 L 0 132 Z"
              fill="#e3edd5"
            />
            <path
              d="M0 108 C 230 74, 470 126, 740 88 C 930 62, 1080 104, 1200 84 L 1200 132 L 0 132 Z"
              fill="#d3e3be"
            />
            {/* Wooden fence posts on left & right */}
            <g stroke="#b69062" strokeWidth="3" strokeLinecap="round" fill="#e5caa0">
              <line x1="68" y1="86" x2="212" y2="80" />
              <line x1="68" y1="98" x2="212" y2="92" />
              <rect x="78" y="72" width="10" height="36" rx="3" />
              <rect x="134" y="69" width="10" height="36" rx="3" />
              <rect x="190" y="67" width="10" height="36" rx="3" />

              <line x1="986" y1="84" x2="1132" y2="76" />
              <line x1="986" y1="96" x2="1132" y2="88" />
              <rect x="1002" y="69" width="10" height="36" rx="3" />
              <rect x="1058" y="66" width="10" height="36" rx="3" />
              <rect x="1114" y="63" width="10" height="36" rx="3" />
            </g>
            {/* Wildflowers */}
            <g>
              <circle cx="248" cy="98" r="4.5" fill="#fffdf7" />
              <circle cx="248" cy="98" r="2" fill="#f2c97e" />
              <circle cx="272" cy="108" r="3.5" fill="#ffe4ae" />
              <circle cx="942" cy="96" r="4.5" fill="#fffdf7" />
              <circle cx="942" cy="96" r="2" fill="#f2c97e" />
              <circle cx="916" cy="108" r="3.5" fill="#f6c7b6" />
              <circle cx="388" cy="112" r="3.5" fill="#fffdf7" />
              <circle cx="812" cy="110" r="3.5" fill="#ffe4ae" />
            </g>
          </svg>

          <span className="home-meadow-cow">
            <Image
              src="/images/say-note-cow.png"
              alt=""
              width={92}
              height={92}
              sizes="72px"
            />
          </span>
        </div>

        <div className="moment-intro-route home-meadow-route">
          <svg
            role="img"
            aria-label="坐好扶稳，下一站户外！"
            viewBox="0 0 420 120"
            preserveAspectRatio="none"
          >
            <defs>
              <path
                id="home-intro-caption-path"
                d="M 42 54 C 136 18, 258 92, 378 58"
              />
            </defs>
            <path
              data-journey-segment
              data-journey-order="0"
              className="moment-intro-line-progress"
              pathLength="1"
              d="M 28 58 C 128 16, 252 94, 372 62 C 394 56, 404 82, 396 108"
            />
            <circle cx="28" cy="58" r="6.5" />
            <text className="moment-route-caption" dy="-10">
              <textPath href="#home-intro-caption-path" startOffset="22%">
                坐好扶稳，下一站户外！
              </textPath>
            </text>
          </svg>
          <p className="moment-route-caption-mobile">坐好扶稳，下一站户外！</p>
        </div>
      </div>
    </section>
  );
}
