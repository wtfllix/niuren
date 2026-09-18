"use client";

import Image from "next/image";
import { useCallback, useRef, useState } from "react";
import {
  Crosshair,
  Gauge,
  LocateFixed,
  Map,
  Minus,
  MousePointer2,
  Plus,
  Ruler,
  ScanLine,
  Target,
} from "lucide-react";

type PubgToolId = "secret-rooms" | "mortar";

type MapPoint = {
  id: number;
  name: string;
  area: string;
  x: number;
  y: number;
};

const mapPoints: MapPoint[] = [
  { id: 1, name: "Yong Cheon 北侧", area: "北部沿海", x: 16.79, y: 14.81 },
  { id: 2, name: "Yong Cheon 西北", area: "北部高地", x: 31.85, y: 16.61 },
  { id: 3, name: "北部海岸", area: "地图北侧", x: 59.22, y: 21.23 },
  { id: 4, name: "北部高地", area: "地图北侧", x: 43.8, y: 24.34 },
  { id: 5, name: "东北高地", area: "地图东北", x: 84.84, y: 26.07 },
  { id: 6, name: "西部山坡", area: "地图西侧", x: 15.26, y: 34.01 },
  { id: 7, name: "西部海湾", area: "地图西侧", x: 12.3, y: 42.88 },
  { id: 8, name: "东部山谷", area: "地图东侧", x: 73.98, y: 49.14 },
  { id: 9, name: "Kang Neung 附近", area: "东部沿海", x: 90.18, y: 58.04 },
  { id: 10, name: "Army Base 附近", area: "地图中南", x: 54.31, y: 63.1 },
  { id: 11, name: "西南海岸", area: "地图西南", x: 11.79, y: 66.71 },
  { id: 12, name: "Oh Hyang 附近", area: "地图东南", x: 78.66, y: 70.57 },
  { id: 13, name: "南部高地", area: "地图南侧", x: 60.84, y: 81.47 },
  { id: 14, name: "Ho San Prison 附近", area: "西南内陆", x: 29.57, y: 82.08 },
  { id: 15, name: "东南海岸", area: "地图最南端", x: 78.1, y: 91.61 },
];

const toolbarItems: Array<{
  id: PubgToolId;
  label: string;
  note: string;
  icon: typeof Map;
  available: boolean;
}> = [
  { id: "secret-rooms", label: "泰戈密室", note: "15 个已知点位", icon: Map, available: true },
  { id: "mortar", label: "迫击炮测距", note: "即将上线", icon: Ruler, available: false },
];

export function PubgTool() {
  const [activeTool, setActiveTool] = useState<PubgToolId>("secret-rooms");
  const [selectedPoint, setSelectedPoint] = useState<number | null>(null);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const dragRef = useRef<{ startX: number; startY: number; originX: number; originY: number } | null>(null);

  const resetMap = useCallback(() => {
    setZoom(1);
    setOffset({ x: 0, y: 0 });
  }, []);

  const changeZoom = useCallback((delta: number) => {
    setZoom((value) => Math.min(2.4, Math.max(0.85, Number((value + delta).toFixed(2)))));
  }, []);

  function startDrag(event: React.PointerEvent<HTMLDivElement>) {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = {
      startX: event.clientX,
      startY: event.clientY,
      originX: offset.x,
      originY: offset.y,
    };
  }

  function moveDrag(event: React.PointerEvent<HTMLDivElement>) {
    if (!dragRef.current) return;
    setOffset({
      x: dragRef.current.originX + event.clientX - dragRef.current.startX,
      y: dragRef.current.originY + event.clientY - dragRef.current.startY,
    });
  }

  function endDrag(event: React.PointerEvent<HTMLDivElement>) {
    if (!dragRef.current) return;
    dragRef.current = null;
    event.currentTarget.releasePointerCapture?.(event.pointerId);
  }

  function selectPoint(id: number) {
    setSelectedPoint(id);
    const point = mapPoints.find((item) => item.id === id);
    if (!point) return;
    setZoom((value) => Math.max(value, 1.25));
    setOffset({ x: (50 - point.x) * 2.2, y: (50 - point.y) * 1.55 });
  }

  return (
    <div className="pubg-page">
      <div className="pubg-shell">
        <header className="pubg-heading">
          <div>
            <p className="pubg-kicker"><Crosshair size={14} aria-hidden="true" /> PUBG FIELD TOOLS</p>
            <h1>PUBG 工具箱</h1>
            <p className="pubg-description">把常用的战术信息收进一个更顺手的工具台。第一版先从泰戈密室开始。</p>
          </div>
          <div className="pubg-heading-meta">
            <span>MAP 01</span>
            <strong>TAEGO</strong>
            <small>版本 42.3 · 2026.09.08</small>
          </div>
        </header>

        <div className="pubg-workspace">
          <aside className="pubg-toolbar" aria-label="PUBG 工具导航">
            <div className="pubg-toolbar-title">
              <span>TOOLS</span>
              <strong>工具栏</strong>
            </div>
            <div className="pubg-tool-list">
              {toolbarItems.map((item) => {
                const Icon = item.icon;
                const current = activeTool === item.id;
                return (
                  <button
                    className={`pubg-tool-item${current ? " is-active" : ""}${!item.available ? " is-disabled" : ""}`}
                    key={item.id}
                    type="button"
                    onClick={() => setActiveTool(item.id)}
                    aria-pressed={current}
                    title={!item.available ? "即将上线" : undefined}
                  >
                    <span className="pubg-tool-icon"><Icon size={18} strokeWidth={1.9} aria-hidden="true" /></span>
                    <span className="pubg-tool-copy"><strong>{item.label}</strong><small>{item.note}</small></span>
                    {!item.available ? <span className="pubg-coming-soon">SOON</span> : null}
                  </button>
                );
              })}
            </div>
            <div className="pubg-toolbar-rule" />
            <div className="pubg-toolbar-tip">
              <MousePointer2 size={16} aria-hidden="true" />
              <p>拖动地图查看区域<br />滚轮或按钮缩放</p>
            </div>
            <div className="pubg-toolbar-footer"><span>NIU123</span><span>UTILITY 01</span></div>
          </aside>

          <section className="pubg-map-panel" aria-label="泰戈密室地图">
            <header className="pubg-map-header">
              <div>
                <p>SECRET ROOMS / TAEGO</p>
                <h2>泰戈密室位置</h2>
              </div>
              <div className="pubg-map-status"><span /><strong>{mapPoints.length}</strong> 个已知点位</div>
            </header>

            {activeTool === "secret-rooms" ? (
              <div className="pubg-map-workspace">
                <div
                  className="pubg-map-viewport"
                  onPointerDown={startDrag}
                  onPointerMove={moveDrag}
                  onPointerUp={endDrag}
                  onPointerCancel={endDrag}
                  onWheel={(event) => {
                    event.preventDefault();
                    changeZoom(event.deltaY > 0 ? -0.1 : 0.1);
                  }}
                  role="application"
                  aria-label="可拖动、可缩放的泰戈地图"
                >
                  <div className="pubg-map-canvas" style={{ transform: `translate(-50%, -50%) translate(${offset.x}px, ${offset.y}px) scale(${zoom})` }}>
                    <Image
                      src="/images/pubg/taego-secret-rooms.webp"
                      alt="泰戈地图与密室位置"
                      width={2088}
                      height={2016}
                      priority
                      draggable={false}
                    />
                    <div className="pubg-map-pins" aria-label="密室点位">
                      {mapPoints.map((point) => (
                        <button
                          className={`pubg-map-pin${selectedPoint === point.id ? " is-selected" : ""}`}
                          key={point.id}
                          type="button"
                          style={{ left: `${point.x}%`, top: `${point.y}%` }}
                          onPointerDown={(event) => event.stopPropagation()}
                          onClick={() => selectPoint(point.id)}
                          aria-label={`${point.id}号密室：${point.name}`}
                        >
                          <span>{String(point.id).padStart(2, "0")}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="pubg-map-overlay-note"><ScanLine size={13} aria-hidden="true" /> DRAG TO EXPLORE</div>
                  <div className="pubg-map-zoom" aria-label="地图缩放控制">
                    <button type="button" title="放大地图" aria-label="放大地图" onClick={() => changeZoom(0.15)}><Plus size={17} /></button>
                    <span>{Math.round(zoom * 100)}%</span>
                    <button type="button" title="缩小地图" aria-label="缩小地图" onClick={() => changeZoom(-0.15)}><Minus size={17} /></button>
                    <button type="button" title="重置地图位置" aria-label="重置地图位置" onClick={resetMap}><LocateFixed size={16} /></button>
                  </div>
                </div>

                <div className="pubg-location-list">
                  <div className="pubg-list-heading"><span>LOCATION INDEX</span><small>点击定位</small></div>
                  <div className="pubg-location-items">
                    {mapPoints.map((point) => (
                      <button className={`pubg-location-item${selectedPoint === point.id ? " is-selected" : ""}`} key={point.id} type="button" onClick={() => selectPoint(point.id)}>
                        <span className="pubg-location-number">{String(point.id).padStart(2, "0")}</span>
                        <span><strong>{point.name}</strong><small>{point.area}</small></span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              <div className="pubg-coming-panel">
                <Gauge size={34} aria-hidden="true" />
                <p className="pubg-kicker">COMING NEXT</p>
                <h3>迫击炮测距</h3>
                <p>测距工具入口已保留。后续会在这里加入落点、距离和角度辅助。</p>
                <button type="button" onClick={() => setActiveTool("secret-rooms")}><Map size={15} /> 返回泰戈密室</button>
              </div>
            )}
            <footer className="pubg-map-footer">
              <span><Target size={13} aria-hidden="true" /> 红色标记为地图原始标注，编号用于快速索引</span>
              <a href="https://pubgsecretrooms.com/taego-secret-room-locations/" target="_blank" rel="noreferrer">参考：PUBG Secret Rooms ↗</a>
            </footer>
          </section>
        </div>
      </div>
    </div>
  );
}
