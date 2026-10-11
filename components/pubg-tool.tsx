"use client";

import Image from "next/image";
import { useState } from "react";
import { erangelSecretRooms } from "@/data/pubg/erangel-secret-rooms";
import { miramarSecretRooms } from "@/data/pubg/miramar-secret-rooms";
import { taegoSecretRooms } from "@/data/pubg/taego-secret-rooms";

const maps = [
  { id: "erangel", name: "艾伦格", englishName: "ERANGEL", detail: "密室位置", image: "/images/pubg/erangel-map.webp", imageSize: 2048, points: erangelSecretRooms },
  { id: "taego", name: "泰戈", englishName: "TAEGO", detail: "密室位置", image: "/images/pubg/taego-map.png", imageSize: 1254, points: taegoSecretRooms },
  { id: "miramar", name: "米拉玛", englishName: "MIRAMAR", detail: "密室位置", image: "/images/pubg/miramar-map.webp", imageSize: 819, points: miramarSecretRooms },
] as const;

export function PubgTool() {
  const [activeMapId, setActiveMapId] = useState<(typeof maps)[number]["id"]>("taego");
  const activeMap = maps.find((map) => map.id === activeMapId)!;

  return (
    <main className="pubg-page">
      <div className="pubg-shell">
        <h1 className="sr-only">{activeMap.name}密室位置</h1>
        <div className="pubg-layout">
          <aside className="pubg-sidebar">
            <div className="pubg-sidebar-heading">
              <span>MAPS</span>
              <h2>地图工具</h2>
            </div>
            <nav aria-label="PUBG 地图工具">
              {maps.map((map) => {
                const current = map.id === activeMapId;
                return (
                  <button className={`pubg-sidebar-link${current ? " is-current" : ""}`} type="button" onClick={() => setActiveMapId(map.id)} aria-pressed={current} key={map.id}>
                    <strong>{map.name}</strong>
                    <small>{map.detail}</small>
                  </button>
                );
              })}
              <a
                className="pubg-sidebar-link"
                href="/pubg/rangefinder"
                target="_blank"
                rel="noopener noreferrer"
                aria-label="迫击炮测距（新标签页打开）"
              >
                <strong>迫击炮测距</strong>
                <small aria-hidden="true">↗</small>
              </a>
            </nav>
            <p className="pubg-sidebar-note">更多地图和工具将在这里加入</p>
          </aside>

          <figure className="pubg-map">
            <div className="pubg-map-image">
              <Image
                key={activeMap.id}
                src={activeMap.image}
                alt={`${activeMap.name}完整地图`}
                width={activeMap.imageSize}
                height={activeMap.imageSize}
                sizes="(max-width: 820px) calc(100vw - 44px), (max-width: 1200px) 70vw, 760px"
                unoptimized
                preload={activeMapId === "taego"}
              />
              {activeMap.points.map((room) => (
                <span
                  key={`${room.x}-${room.y}`}
                  className="pubg-map-point"
                  role="img"
                  aria-label={`${room.name}密室`}
                  style={{ left: `${room.x}%`, top: `${room.y}%` }}
                />
              ))}
            </div>
            <figcaption>密室位置</figcaption>
          </figure>
        </div>
      </div>
    </main>
  );
}
