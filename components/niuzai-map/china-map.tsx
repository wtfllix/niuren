"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { chinaPaths } from "@/data/niuzai-map/china-paths";
import type { CurrentLocation, ProvinceMapData } from "./map-types";
import { provinceByCode } from "./provinces";
import { MapHeader } from "./map-header";
import { LocationConfirm } from "./location-confirm";
import { ProvinceTooltip } from "./province-tooltip";

type Position = { x: number; y: number };

function lightLevel(count: number) {
  if (count === 0) return 0;
  if (count < 50) return 1;
  if (count < 200) return 2;
  return 3;
}

const labelCodes = new Set(["150000", "230000", "370000", "320000", "420000", "510000", "530000", "540000", "630000", "650000", "440000", "460000", "710000"]);
const smallProvinceCodes = new Set(["110000", "120000", "310000", "810000", "820000"]);

export function ChinaMap({ data, currentLocation }: { data: ProvinceMapData[]; currentLocation: CurrentLocation }) {
  const router = useRouter();
  const boardRef = useRef<HTMLDivElement>(null);
  const [activeCode, setActiveCode] = useState<string | null>(null);
  const [cardPosition, setCardPosition] = useState<Position>({ x: 18, y: 18 });
  const [location, setLocation] = useState<CurrentLocation | null>(currentLocation);
  const [showMessage, setShowMessage] = useState(false);
  const byName = new Map(data.map((item) => [item.province, item]));
  const activeProvince = activeCode ? provinceByCode.get(activeCode) : undefined;
  const activeData = activeProvince ? byName.get(activeProvince.province) : undefined;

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

  function activateProvince(code: string) {
    const province = provinceByCode.get(code);
    if (!province) return;
    if (window.matchMedia("(hover: hover) and (pointer: fine)").matches) {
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
      <div className="niuzai-map-intro"><span>01 / 全国足迹</span><p>轻轻掠过一片土地，看看牛崽们留下的故事。</p><span>点选省份，继续走走 ↗</span></div>
      <section className="niuzai-map-board" ref={boardRef} aria-label="可交互的中国省级牛崽地图" onPointerLeave={(event) => { if (event.pointerType === "mouse") setActiveCode(null); }}>
        <div className="niuzai-map-paper-label" aria-hidden="true">CHINA · 牛崽足迹地图 <span>手绘旅行手账</span></div>
        <svg className="niuzai-china-svg" viewBox="0 0 1000 660" role="img" aria-label="中国省级地图，可选择省份查看牛崽数量" preserveAspectRatio="xMidYMid meet">
          <defs>
            <linearGradient id="wash-0" x1="0" y1="0" x2=".9" y2="1"><stop stopColor="#dce7cf"/><stop offset=".48" stopColor="#e5ead7"/><stop offset="1" stopColor="#d6dfc6"/></linearGradient>
            <linearGradient id="wash-1" x1="0" y1="0" x2="1" y2=".8"><stop stopColor="#e8dfb8"/><stop offset=".65" stopColor="#eee4bd"/><stop offset="1" stopColor="#e0d6af"/></linearGradient>
            <linearGradient id="wash-2" x1="0" y1="0" x2=".9" y2="1"><stop stopColor="#eacb87"/><stop offset=".5" stopColor="#f1dba6"/><stop offset="1" stopColor="#e6c780"/></linearGradient>
            <linearGradient id="wash-3" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#dfbb73"/><stop offset=".55" stopColor="#ebd092"/><stop offset="1" stopColor="#dcb571"/></linearGradient>
          </defs>
          <g className="niuzai-map-decor" aria-hidden="true">
            <path d="M116 149c10-13 17-14 30-1 10-11 20-10 31 5M180 145c8-10 15-10 23-1" />
            <path d="M136 170c20-11 43-8 62 1" />
            <path d="M723 90c12-10 26-8 38 0 9-13 28-15 40-2 13-5 23-1 29 6" />
            <path d="M829 112c19 2 36 0 51-8" />
            <circle cx="880" cy="136" r="21" />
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
                    d={shape.d}
                    fill={`url(#wash-${level})`}
                    role="button"
                    tabIndex={0}
                    aria-label={`${province.fullName}，${item?.count ?? 0}只牛崽，查看省份信息`}
                    onPointerEnter={(event) => { if (event.pointerType === "mouse") selectProvince(shape.code, event.clientX, event.clientY); }}
                    onPointerMove={(event) => { if (event.pointerType === "mouse" && activeCode === shape.code) placeCard(event.clientX, event.clientY); }}
                    onFocus={() => { setActiveCode(shape.code); setCardPosition({ x: Math.min(shape.x + 20, 700), y: Math.min(shape.y + 20, 310) }); }}
                    onClick={() => activateProvince(shape.code)}
                    onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); setActiveCode(shape.code); } }}
                  />
                  {smallProvinceCodes.has(shape.code) ? <circle className="niuzai-province-hit" cx={shape.x} cy={shape.y} r="10" onPointerEnter={(event) => { if (event.pointerType === "mouse") selectProvince(shape.code, event.clientX, event.clientY); }} onClick={() => activateProvince(shape.code)} /> : null}
                </g>
              );
            })}
          </g>
          <g className="niuzai-map-labels" aria-hidden="true">
            {chinaPaths.filter((shape) => labelCodes.has(shape.code)).map((shape) => <text key={shape.code} x={shape.x} y={shape.y}>{provinceByCode.get(shape.code)?.province}</text>)}
          </g>
          {location?.confirmed ? <g className="niuzai-location-dot" transform="translate(480 385)" aria-label={`我在${location.city}`}><circle className="niuzai-location-ripple" r="16"/><circle className="niuzai-location-ring" r="10"/><circle className="niuzai-location-core" r="4"/></g> : null}
          <g className="niuzai-map-compass" transform="translate(930 280)" aria-hidden="true"><circle r="28"/><path d="M0-20v40M-20 0h40M0-18l4 15-4 3-4-3Z"/><text y="-35">N</text></g>
        </svg>
        <div className="niuzai-map-seal" aria-hidden="true"><span>牛棚</span><small>足迹漫游</small></div>
        {activeProvince && activeData ? <div className="niuzai-tooltip-position" style={{ left: cardPosition.x, top: cardPosition.y }}><ProvinceTooltip province={activeProvince} data={activeData} isCurrent={Boolean(location?.confirmed && location.province === activeProvince.province)} /></div> : null}
      </section>
      {activeProvince && activeData ? <div className="niuzai-mobile-card"><ProvinceTooltip province={activeProvince} data={activeData} isCurrent={Boolean(location?.confirmed && location.province === activeProvince.province)} /></div> : null}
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
