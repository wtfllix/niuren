"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { Province } from "./map-types";
import type { MapLocationStats } from "@/lib/profile-location";
import { mapProvinceData } from "./map-data";

export function ProvinceDetail({ province }: { province: Province }) {
  const [stats, setStats] = useState<MapLocationStats | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    void fetch("/api/v1/map/stats", { cache: "no-store", signal: controller.signal })
      .then(async (response) => { if (!response.ok) throw new Error(); return await response.json() as MapLocationStats; })
      .then((payload) => { if (!controller.signal.aborted) setStats(payload); })
      .catch(() => { if (!controller.signal.aborted) setError(true); });
    return () => controller.abort();
  }, []);
  const data = stats ? mapProvinceData(stats).find((item) => item.province === province.province) : null;
  return (
    <div className="niuzai-detail-page shell">
      <Link className="niuzai-detail-back" href="/map">← 返回全国地图</Link>
      <div className="niuzai-detail-card">
        <span className="niuzai-map-eyebrow">NIUZAI ATLAS · 省份手账</span>
        <h1>{province.fullName}</h1>
        <p>这一页，留给牛崽们在{province.province}的下一段旅程。</p>
        {data ? <div className="niuzai-detail-stats"><div><strong>{data.count}</strong><span>只牛崽</span></div><div><strong>{data.cityCount}</strong><span>个城市达到公开人数</span></div></div> : <p role="status">{error ? "地区统计暂时不可用，请稍后重试。" : "正在读取地区统计…"}</p>}
        <div className="niuzai-detail-coming"><span aria-hidden="true">✦</span><h2>省内地图即将开放</h2><p>先回全国地图，看看其他地方的足迹吧。</p></div>
      </div>
    </div>
  );
}
