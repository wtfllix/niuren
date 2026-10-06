import Link from "next/link";
import type { Province, ProvinceMapData } from "./map-types";

export function ProvinceTooltip({ province, data, isCurrent, isOverseas = false }: { province: Province; data: ProvinceMapData; isCurrent: boolean; isOverseas?: boolean }) {
  return (
    <aside className="niuzai-province-card" aria-live="polite" aria-label={`${province.fullName}牛崽信息`}>
      <div className="niuzai-province-card-top">
        <span>{isOverseas ? "WORLD · 海外足迹" : `NO. ${province.code.slice(0, 2)} · 旅行手账`}</span>
        {isCurrent ? <small>我在这里</small> : null}
      </div>
      <h3>{province.fullName}</h3>
      <div className="niuzai-province-main-count"><span aria-hidden="true">🐮</span><strong>{data.count}</strong><span>只牛崽</span></div>
      <div className="niuzai-province-meta"><span>已点亮 {data.cityCount} 个城市</span><span>今日新增 +{data.todayNew}</span></div>
      <div className="niuzai-province-cities">
        <h4>牛崽最多</h4>
        {data.topCities.length ? (
          <ol>{data.topCities.slice(0, 3).map(({ city, count }) => <li key={city}><span>{city}</span><strong>{count}</strong></li>)}</ol>
        ) : <p>这里还没有牛崽留下足迹</p>}
      </div>
      {!isOverseas ? <Link className="niuzai-province-card-link" href={`/map/${province.slug}`}>查看{province.province} <span aria-hidden="true">→</span></Link> : null}
    </aside>
  );
}
