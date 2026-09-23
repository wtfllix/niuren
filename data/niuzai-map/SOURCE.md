# 牛崽地图底稿

`china-paths.ts` 是省级 GeoJSON 简化后生成的 SVG path 数据，地图运行时不加载 GeoJSON 或地图 SDK。

- 原始数据：[Supeset/China-GeoData 的 `china_province_full.geojson`](https://github.com/Supeset/China-GeoData/blob/main/geojson/china_province_full.geojson)
- 许可证：[MIT，© 2025 圈集](https://github.com/Supeset/China-GeoData/blob/main/LICENSE)
- 映射键：原始数据 `properties.adcode` → `china-paths.ts` 的 `code` → `components/niuzai-map/provinces.ts` 的 `code`。
- 制图处理：经纬度投影到 1000 × 660 的 SVG 画布，路径按约 0.65 像素容差简化。海南省远离主岛的南海岛屿在此尺寸下未绘制；第一版是交互示意图，不作为测绘底图。

动态人数、颜色层级和详情入口均通过上述 code 映射到省份数据；SVG 几何不含 Mock 人数。
