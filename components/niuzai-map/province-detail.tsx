import Link from "next/link";
import type { Province, ProvinceMapData } from "./map-types";

export function ProvinceDetail({ province, data }: { province: Province; data: ProvinceMapData }) {
  return (
    <div className="niuzai-detail-page shell">
      <Link className="niuzai-detail-back" href="/map">← 返回全国地图</Link>
      <div className="niuzai-detail-card">
        <span className="niuzai-map-eyebrow">NIUZAI ATLAS · 省份手账</span>
        <h1>{province.fullName}</h1>
        <p>这一页，留给牛崽们在{province.province}的下一段旅程。</p>
        <div className="niuzai-detail-stats"><div><strong>{data.count}</strong><span>只牛崽</span></div><div><strong>{data.cityCount}</strong><span>个城市已点亮</span></div></div>
        <div className="niuzai-detail-coming"><span aria-hidden="true">✦</span><h2>省内地图即将开放</h2><p>先回全国地图，看看其他地方的足迹吧。</p></div>
      </div>
    </div>
  );
}
