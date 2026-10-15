# 牛崽地图底图来源

- 原始数据：[Supeset/China-GeoData](https://github.com/Supeset/China-GeoData)，固定提交 `5822c4c0a0bdfd73327f9454976c8661bfd6ad9f`。
- 文件：[geojson/china_province_full.geojson](https://github.com/Supeset/China-GeoData/blob/5822c4c0a0bdfd73327f9454976c8661bfd6ad9f/geojson/china_province_full.geojson)。本目录保留原文件及 MIT 许可证。
- 生成：在仓库根目录执行 `node scripts/build-niuzai-map.mjs`，产出 `data/niuzai-map/china-paths.ts`。所有面、内环和顶点均保留，禁止按面积、纬度或显示比例丢弃岛屿；海上有关线段独立绘制，不参与省份计数。
- 投影：`x = longitude × 14.7 − 1050.45`，`y = 872.235 − latitude × 15.9`；`viewBox="0 0 1000 870"` 覆盖原始完整范围，南至曾母暗沙以南。主图与南海诸岛采用同一比例，无附图搬移。

## 2026-10-15 检查与修正

原页面包含全部 34 个省级行政区，台湾省、香港特别行政区、澳门特别行政区均在中国省级数据中，与海外分别统计。但是 SVG 注释明确省略了海南以南岛屿；原始海上有关线段未渲染，台湾部分小岛路径也因简化而退化。

本次恢复原始几何，包括海南省全部 133 个多边形、台湾省全部 14 个多边形、香港全部 9 个多边形、澳门全部 2 个多边形，以及原始数据中的 10 段海上有关线段。标注钓鱼岛、赤尾屿、南海诸岛，取消会位移边界的铅笔滤镜及边界重影。自动检查 34 区与位置白名单一致、藏南及阿克赛钦代表点在相应区域内、关键岛屿保留、全部坐标在画布内，以及原始几何与生成结果一致。

地图使用的 `public/fonts/ma-shan-zheng-map.ttf` 是 Ma Shan Zheng 裁剪字库，本次保留原字形并补入地图组件和省级名称中使用的字符，避免岛屿注记显示为方框。字体源：[Google Fonts / Ma Shan Zheng](https://github.com/google/fonts/tree/main/ofl/mashanzheng)，OFL 许可证位于 `public/fonts/ma-shan-zheng-map-OFL.txt`。

核对依据：[自然资源部《公开地图内容表示规范》（自然资规〔2023〕2号，政府网站转载全文）](https://www.gsjn.gov.cn/zfxxgk/zfbmxxgk/zrzyj/fdzdgknr/zrzyxx/chdlxxgl/art/2023/art_7e0a51d9da3940eab95575cf98963df0.html)，重点是第五至十条。官方标准地图入口：[自然资源部标准地图服务系统](https://bzdt.ch.mnr.gov.cn/)。

这里使用的是第三方开源地理数据；几何完整性检查不等于官方地图审核，也不能证明每一段国界均与标准样图完全一致。本次没有取得官方标准样图逐段比对或审图结果，不标注或借用官方审图号，不宣称“已通过审图”或“完全符合官方标准”。后续替换数据应保留可追溯来源，重新进行完整性检查和官方样图核对。
