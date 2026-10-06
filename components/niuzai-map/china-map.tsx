"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { chinaPaths } from "@/data/niuzai-map/china-paths";
import type { CurrentLocation, Province, ProvinceMapData } from "./map-types";
import { provinceByCode } from "./provinces";
import { MapHeader } from "./map-header";
import { LocationConfirm } from "./location-confirm";
import { ProvinceTooltip } from "./province-tooltip";

type Position = { x: number; y: number };
type MapLabel = Position & { size?: number; leader?: string; anchor?: "start" | "end" };

function lightLevel(count: number) {
  if (count === 0) return 0;
  if (count < 50) return 1;
  if (count < 200) return 2;
  return 3;
}

const smallProvinceCodes = new Set(["110000", "120000", "310000", "810000", "820000"]);
const overseasRegion: Province = { code: "overseas", province: "海外", fullName: "海外", slug: "overseas" };

// Label positions are separate from the source geometry's capital-city anchors.
// Small coastal regions use leader lines so every name remains legible.
const labelLayout: Record<string, MapLabel> = {
  "110000": { x: 706, y: 192, size: 19, anchor: "start", leader: "M660.7 237.8 Q680 234 684 210 L701 194" },
  "120000": { x: 730, y: 263, size: 19, anchor: "start", leader: "M672.2 250.1 Q690 258 725 263" },
  "130000": { x: 643, y: 280 },
  "140000": { x: 590, y: 269 },
  "150000": { x: 635, y: 173, size: 24 },
  "210000": { x: 752, y: 217 },
  "220000": { x: 807, y: 173 },
  "230000": { x: 834, y: 110, size: 26 },
  "310000": { x: 785, y: 378, size: 19, anchor: "start", leader: "M735.2 375.7 Q757 369 780 378" },
  "320000": { x: 705, y: 344 },
  "330000": { x: 715, y: 411 },
  "340000": { x: 668, y: 369 },
  "350000": { x: 686, y: 462 },
  "360000": { x: 650, y: 435 },
  "370000": { x: 692, y: 295 },
  "410000": { x: 614, y: 332 },
  "420000": { x: 601, y: 378 },
  "430000": { x: 590, y: 436 },
  "440000": { x: 614, y: 497 },
  "450000": { x: 540, y: 494 },
  "460000": { x: 571, y: 578, size: 19 },
  "500000": { x: 535, y: 395, size: 19 },
  "510000": { x: 458, y: 392, size: 26 },
  "520000": { x: 516, y: 446 },
  "530000": { x: 441, y: 480, size: 24 },
  "540000": { x: 261, y: 373, size: 28 },
  "610000": { x: 551, y: 321 },
  "620000": { x: 470, y: 298 },
  "630000": { x: 369, y: 312, size: 26 },
  "640000": { x: 510, y: 277, size: 19 },
  "650000": { x: 202, y: 218, size: 30 },
  "710000": { x: 785, y: 495, anchor: "start", leader: "M730 494 Q755 486 780 495" },
  "810000": { x: 678, y: 539, size: 19, anchor: "start", leader: "M627.9 517.4 Q649 537 673 539" },
  "820000": { x: 617, y: 557, size: 19, anchor: "end", leader: "M618.7 519.3 Q607 540 621 551" },
};

export function ChinaMap({ data, overseasData, currentLocation }: { data: ProvinceMapData[]; overseasData: ProvinceMapData; currentLocation: CurrentLocation }) {
  const router = useRouter();
  const boardRef = useRef<HTMLDivElement>(null);
  const [activeCode, setActiveCode] = useState<string | null>(null);
  const [cardPosition, setCardPosition] = useState<Position>({ x: 18, y: 18 });
  const [location, setLocation] = useState<CurrentLocation | null>(currentLocation);
  const [showMessage, setShowMessage] = useState(false);
  const byName = new Map(data.map((item) => [item.province, item]));
  const isOverseas = activeCode === overseasRegion.code;
  const activeProvince = isOverseas ? overseasRegion : activeCode ? provinceByCode.get(activeCode) : undefined;
  const activeData = isOverseas ? overseasData : activeProvince ? byName.get(activeProvince.province) : undefined;

  function selectOverseas() {
    setActiveCode(overseasRegion.code);
    const board = boardRef.current;
    const marker = board?.querySelector(".niuzai-overseas-marker");
    if (!board || !marker) return;
    const boardRect = board.getBoundingClientRect();
    const markerRect = marker.getBoundingClientRect();
    setCardPosition({
      x: Math.max(12, markerRect.left - boardRect.left - 286),
      y: Math.max(12, Math.min(markerRect.top - boardRect.top, boardRect.height - 338)),
    });
  }

  function placeCard(clientX: number, clientY: number) {
    const rect = boardRef.current?.getBoundingClientRect();
    if (!rect) return;
    setCardPosition({
      x: Math.max(12, Math.min(clientX - rect.left + 18, rect.width - 286)),
      y: Math.max(12, Math.min(clientY - rect.top + 18, rect.height - 338)),
    });
  }

  function selectProvince(code: string, clientX?: number, clientY?: number) {
    setActiveCode(code);
    if (clientX !== undefined && clientY !== undefined) placeCard(clientX, clientY);
  }

  function activateProvince(code: string, pointerType?: string) {
    const province = provinceByCode.get(code);
    if (!province) return;
    if (pointerType !== "touch" && window.matchMedia("(hover: hover) and (pointer: fine)").matches) {
      router.push(`/map/${province.slug}`);
    } else {
      setActiveCode(code);
    }
  }

  function confirmLocation() {
    if (!location) return;
    setLocation({ ...location, confirmed: true });
    setShowMessage(true);
    window.setTimeout(() => setShowMessage(false), 3500);
  }

  return (
    <div className="niuzai-map-page shell">
      <MapHeader data={data} />
      <div className="niuzai-map-intro"><span>01 / 全国足迹</span><p>每一站，都有同路人。</p><span>点选省份，继续走走 ↗</span></div>
      <section className="niuzai-map-board" ref={boardRef} aria-label="可交互的中国省级牛崽地图与海外位置" onPointerLeave={(event) => { if (event.pointerType === "mouse") setActiveCode(null); }}>
        <div className="niuzai-map-paper-label" aria-hidden="true">CHINA · 牛崽足迹地图 <span>手绘旅行手账</span></div>
        <svg className="niuzai-china-svg" viewBox="0 0 1000 660" role="img" aria-label="中国省级地图，可选择省份或海外位置查看牛崽数量" preserveAspectRatio="xMidYMid meet">
          <defs>
            <linearGradient id="wash-0" x1="0" y1="0" x2=".9" y2="1"><stop stopColor="#c8d6b7"/><stop offset=".48" stopColor="#e5ebd7"/><stop offset="1" stopColor="#c4d2ad"/></linearGradient>
            <linearGradient id="wash-1" x1="0" y1="0" x2="1" y2=".8"><stop stopColor="#e3d3a8"/><stop offset=".65" stopColor="#f5ebca"/><stop offset="1" stopColor="#dcca9e"/></linearGradient>
            <linearGradient id="wash-2" x1="0" y1="0" x2=".9" y2="1"><stop stopColor="#e6be86"/><stop offset=".5" stopColor="#f5dfb7"/><stop offset="1" stopColor="#ddbb85"/></linearGradient>
            <linearGradient id="wash-3" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#d9a568"/><stop offset=".55" stopColor="#eed2a1"/><stop offset="1" stopColor="#d5a36b"/></linearGradient>
            <filter id="niuzai-pencil" x="-2%" y="-2%" width="104%" height="104%">
              <feTurbulence type="fractalNoise" baseFrequency=".045" numOctaves="2" seed="12" result="pencil-noise" />
              <feDisplacementMap in="SourceGraphic" in2="pencil-noise" scale="1.4" xChannelSelector="R" yChannelSelector="G" />
            </filter>
            <filter id="niuzai-watercolor" x="0" y="0" width="100%" height="100%">
              <feTurbulence type="fractalNoise" baseFrequency=".65" numOctaves="3" seed="8" result="paper-grain" />
              <feColorMatrix in="paper-grain" type="saturate" values="0" />
              <feComponentTransfer><feFuncA type="linear" slope=".16" /></feComponentTransfer>
              <feBlend in="SourceGraphic" mode="multiply" />
              <feComposite in2="SourceGraphic" operator="in" />
            </filter>
          </defs>
          <g className="niuzai-map-decor" aria-hidden="true">
            <path d="M99 92c7-12 18-12 26-2 8-17 26-17 36-3 12-5 21-2 25 6-26 7-59 7-87-1ZM112 106q34 6 63-1" />
            <g transform="translate(897 257)"><circle r="18"/><path d="M0-27v-7M0 27v7M-27 0h-7M27 0h7M-20-20l-5-5M20 20l5 5M20-20l5-5M-20 20l-5 5"/></g>
            <path d="M116 452q17-13 34 0t34 0M126 463q17-13 34 0t34 0" />
          </g>
          <g className="niuzai-province-shapes">
            {chinaPaths.map((shape) => {
              const province = provinceByCode.get(shape.code);
              if (!province) return null;
              const item = byName.get(province.province);
              const level = lightLevel(item?.count ?? 0);
              const selected = activeCode === shape.code;
              return (
                <g key={shape.code} className={`niuzai-province is-level-${level}${selected ? " is-active" : ""}`} data-code={shape.code}>
                  <path
                    className="niuzai-province-fill"
                    d={shape.d}
                    fill={`url(#wash-${level})`}
                    role="button"
                    tabIndex={0}
                    aria-label={`${province.fullName}，${item?.count ?? 0}只牛崽，查看省份信息`}
                    onPointerEnter={(event) => { if (event.pointerType === "mouse") selectProvince(shape.code, event.clientX, event.clientY); }}
                    onPointerMove={(event) => { if (event.pointerType === "mouse" && activeCode === shape.code) placeCard(event.clientX, event.clientY); }}
                    onFocus={(event) => {
                      // Pointer focus must not move the hover card under the click.
                      if (!event.currentTarget.matches(":focus-visible")) return;
                      const rect = event.currentTarget.getBoundingClientRect();
                      selectProvince(shape.code, rect.right, rect.top);
                    }}
                    onClick={(event) => activateProvince(shape.code, (event.nativeEvent as PointerEvent).pointerType)}
                    onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); setActiveCode(shape.code); } }}
                  />
                  <path className="niuzai-province-pencil" d={shape.d} aria-hidden="true" />
                  <path className="niuzai-province-pencil niuzai-province-pencil-echo" d={shape.d} aria-hidden="true" />
                  {smallProvinceCodes.has(shape.code) ? <circle className="niuzai-province-hit" cx={shape.x} cy={shape.y} r="10" onPointerEnter={(event) => { if (event.pointerType === "mouse") selectProvince(shape.code, event.clientX, event.clientY); }} onClick={(event) => activateProvince(shape.code, (event.nativeEvent as PointerEvent).pointerType)} /> : null}
                </g>
              );
            })}
          </g>
          <g className="niuzai-map-labels" aria-hidden="true">
            {chinaPaths.map((shape) => {
              const province = provinceByCode.get(shape.code);
              if (!province) return null;
              const label: MapLabel = labelLayout[shape.code] ?? shape;
              return (
                <g key={shape.code} className={activeCode === shape.code ? "is-active" : undefined}>
                  {label.leader ? <><path className="niuzai-label-leader" d={label.leader} /><circle className="niuzai-label-dot" cx={shape.x} cy={shape.y} r="2.2" /></> : null}
                  <text x={label.x} y={label.y} style={label.size ? { fontSize: label.size } : undefined} textAnchor={label.anchor} data-province-code={shape.code}>{province.province}</text>
                </g>
              );
            })}
          </g>
          <g className="niuzai-map-sketches" aria-hidden="true">
            <path d="M156 181l12-17 14 18m-17-12 4 3 3-3m7 9 9-12 12 16M214 344l14-21 17 23m-21-14 5 4 4-3m7 9 11-15 15 17M424 447l8-12 10 13m-3-3 8-14 12 17" />
          </g>
          {location?.confirmed ? <g className="niuzai-location-dot" transform="translate(480 385)" aria-label={`我在${location.city}`}><circle className="niuzai-location-ripple" r="16"/><circle className="niuzai-location-ring" r="10"/><circle className="niuzai-location-core" r="4"/></g> : null}
          <g className="niuzai-map-compass" transform="translate(930 280)" aria-hidden="true"><circle r="28"/><path d="M0-20v40M-20 0h40M0-18l4 15-4 3-4-3Z"/><text y="-35">N</text></g>
          <g className={`niuzai-overseas-marker${isOverseas ? " is-active" : ""}`} transform="translate(895 425)" data-code="overseas">
            <path
              className="niuzai-overseas-hit"
              d="M-49-47Q0-54 48-45L50 63Q3 71-48 62Z"
              role="button"
              tabIndex={0}
              aria-label={`海外，${overseasData.count}只牛崽，查看海外信息`}
              aria-pressed={isOverseas}
              onPointerEnter={(event) => { if (event.pointerType === "mouse") selectOverseas(); }}
              onFocus={selectOverseas}
              onClick={selectOverseas}
              onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); selectOverseas(); } }}
            />
            <g className="niuzai-overseas-art" aria-hidden="true">
              <path className="niuzai-overseas-orbit" d="M-41 8Q-36 40 12 25T40-14" />
              <circle className="niuzai-overseas-globe" r="29" />
              <path className="niuzai-overseas-grid" d="M0-29C-21-14-21 14 0 29C21 14 21-14 0-29ZM-28-8Q0 3 28-8M-28 8Q0 19 28 8" />
              <path className="niuzai-overseas-plane" d="M31-29l17-5-7 16-3-8Z" />
              <text className="niuzai-overseas-label" y="46">海外</text>
              <text className="niuzai-overseas-count" y="65">{overseasData.count} 只牛崽</text>
            </g>
          </g>
        </svg>
        <div className="niuzai-map-seal" aria-hidden="true"><span>牛棚</span><small>足迹漫游</small></div>
        {activeProvince && activeData ? <div className="niuzai-tooltip-position" style={{ left: cardPosition.x, top: cardPosition.y }}><ProvinceTooltip province={activeProvince} data={activeData} isOverseas={isOverseas} isCurrent={Boolean(location?.confirmed && location.province === activeProvince.province)} /></div> : null}
      </section>
      {activeProvince && activeData ? <div className="niuzai-mobile-card"><ProvinceTooltip province={activeProvince} data={activeData} isOverseas={isOverseas} isCurrent={Boolean(location?.confirmed && location.province === activeProvince.province)} /></div> : null}
      <p className="niuzai-map-scroll-hint">左右滑动地图，看看每个省份 ↔</p>
      <div className="niuzai-map-bottom">
        <div className="niuzai-map-legend" aria-label="省份点亮程度"><span>足迹深浅</span><i className="is-level-0"/>尚未点亮<i className="is-level-1"/>1–49<i className="is-level-2"/>50–199<i className="is-level-3"/>200+</div>
        <p>数据为展示用 Mock · 轻点省份可查看前三座城市</p>
      </div>
      {location && !location.confirmed ? <LocationConfirm location={location} onConfirm={confirmLocation} onDismiss={() => setLocation(null)} /> : null}
      {location?.confirmed ? <p className="niuzai-location-confirmed">✦ 我在{location.city} · 已点亮这一站</p> : null}
      {showMessage ? <div className="niuzai-light-message" role="status">{location?.city}被点亮啦 🐮</div> : null}
    </div>
  );
}
