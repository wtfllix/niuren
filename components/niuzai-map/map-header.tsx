import type { ProvinceMapData } from "./map-types";

export function MapHeader({ data }: { data: ProvinceMapData[] }) {
  const lit = data.filter((item) => item.count > 0).length;
  const count = data.reduce((total, item) => total + item.count, 0);
  const today = data.reduce((total, item) => total + item.todayNew, 0);

  return (
    <header className="niuzai-map-header">
      <div className="niuzai-map-heading">
        <span className="niuzai-map-eyebrow">NIUZAI ATLAS · 牛棚旅行手账</span>
        <h1>牛崽<span>地图</span></h1>
        <p>看看全国的牛崽，都藏在哪里。</p>
      </div>
      <div className="niuzai-map-stats" aria-label="全国牛崽分布统计">
        <div><strong>{lit}</strong><span>个省份已点亮</span></div>
        <div><strong>{count.toLocaleString("zh-CN")}</strong><span>只牛崽</span></div>
        <div><strong>+{today}</strong><span>今日新足迹</span></div>
      </div>
    </header>
  );
}
