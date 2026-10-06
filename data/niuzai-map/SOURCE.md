# 牛崽地图底稿

`china-paths.ts` 是省级 GeoJSON 简化后生成的 SVG path 数据，地图运行时不加载 GeoJSON 或地图 SDK。

- 原始数据：[Supeset/China-GeoData 的 `china_province_full.geojson`](https://github.com/Supeset/China-GeoData/blob/main/geojson/china_province_full.geojson)
- 许可证：[MIT，© 2025 圈集](https://github.com/Supeset/China-GeoData/blob/main/LICENSE)
- 映射键：原始数据 `properties.adcode` → `china-paths.ts` 的 `code` → `components/niuzai-map/provinces.ts` 的 `code`。
- 制图处理：经纬度投影到 1000 × 660 的 SVG 画布，路径按约 0.65 像素容差简化。海南省远离主岛的南海岛屿在此尺寸下未绘制；第一版是交互示意图，不作为测绘底图。

动态人数、颜色层级和详情入口均通过上述 code 映射到省份数据；SVG 几何不含 Mock 人数。

省名排版位于 `components/niuzai-map/china-map.tsx` 的 `labelLayout`，独立于底稿中的省会坐标。全部 34 个省级地区显示名称，小面积地区使用引线；水彩颗粒与铅笔复描由 SVG 装饰层实现。

地图标题、省名和右侧“海外”标记使用 [Ma Shan Zheng 毛笔字体](https://github.com/googlefonts/mashanzheng)。`public/fonts/ma-shan-zheng-map.ttf` 是通过 Google Fonts `text` 参数生成的中文子集（约 56 KB），仅包含地图静态文案、全部省名与“海外”字样；新增手写文案时需要补充相应字形。字体随本站静态资源提供，不请求外部字体服务。许可证为 SIL Open Font License 1.1，随附于 `public/fonts/ma-shan-zheng-map-OFL.txt`。

“海外”是全国地图右侧的汇总位置，示例信息位于 `components/niuzai-map/mock-data.ts` 的 `mockOverseasData`，不纳入省份点亮数量，也不生成独立省份路由。
