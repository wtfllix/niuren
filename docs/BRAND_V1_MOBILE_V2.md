# 三千牛棚 · Brand V1 移动端布局收敛 V2

日期：2026-11-03。分支：`feat/brand-header-music`，延续多页面共享主题的未提交改动。

本轮只做响应式布局收敛：移动端 Header 高度、Logo/人数胶囊/导航组排列、二级页面 Section Banner 视觉等级。不重新设计 Brand V1，不改轮播、时间轴、音乐播放器、签到流程、API 或认证。

## 1. 开发前审计

### 1.1 当前高度与构成

| 视口 | Header 高度 | Logo | 人数胶囊 | 导航 | 外层/间距 |
| --- | ---: | --- | --- | --- | --- |
| 320 | 230.3 | 180×63.3 | 285.6×36（含签到 96） | 290×94（2 行：4+3） | padding 10，gap 8 |
| 375 | 232.3 | 180×63.3 | 299.6×36 | 345×96（2 行：4+3） | padding 10，gap 8 |
| 390 | 232.3 | 180×63.3 | 299.6×36 | 360×96（2 行：4+3） | padding 10，gap 8 |
| 430 | 232.3 | 180×63.3 | 299.6×36 | 400×96（2 行：4+3） | padding 10，gap 8 |
| 768 | 146.3 | 220×77.3 | 320.6×36 | 566.9×44（1 行） | padding 8，行距 8 |
| 1024 | 146.3 | 220×77.3 | 322.6×36 | 566.9×44（1 行） | padding 8，行距 8 |
| 1440 | 87.0 | 220×77.3 | 322.6×36 | 566.9×44（1 行） | padding 0 |

移动端高度构成：Logo 行 63.3 + 人数/签到行 36 + 导航两行 96 + 三段 gap 16 + 上下 padding 20 + 底边 1 ≈ 232。浪费主要来自 **Logo 与人数胶囊各占一行**、上下 padding 10、行距 8，而不是按钮本身过大。

### 1.2 导航结构

实际入口为 7 个：主页、牛棚社区、互动、弹幕、工具、更多、头像。互动/弹幕/工具/更多是 Dropdown，不是独立路由。所有入口在 320–430 均需要保留，不能简单隐藏。

## 2. 三种导航方案评估

| 方案 | 结论 | 原因 |
| --- | --- | --- |
| A. 两行内容自适应紧凑排列 | **采用** | 保留全部 7 个入口与现有 Dropdown/IA；Logo 与人数/签到合并到同一行（320 首页右侧上下两枚），导航仍为两行。无需新增导航体系。 |
| B. 高频入口一行 + 次级收纳「更多」 | 不采用 | 需要把弹幕/工具等入口迁入「更多」或新增二级结构，改变现有 IA，容易重复/遗漏，且降低直接可达性。 |
| C. 单行横向滚动导航 | 不采用 | 320–390 下会有 2–4 个入口默认在屏幕外，当前页可能不可见；需要额外滚动提示与自动定位，可发现性弱于两行。 |

最终选择 A：**两行导航保留 + Logo/人数胶囊合并行 + 紧凑间距**。所有导航入口仍然同时可见。

## 3. 实现

### 3.1 Header

- ≤430px：`.header-inner` 改为两列（Logo | 人数/签到）+ 第二行导航，`padding-block: 6px`、`gap: 6px`，导航 gap 6px、按钮水平 padding 10px。
- Logo 150px（原 180px）；人数胶囊压缩为 `🐮 1,234`（32px 高）；签到保持 36px，完整文案与流程不变。
- 375/390/430：Logo 与人数胶囊同排，Header 高度 165.7。导航两行，375px 为 4+3，390/430px 为 5+2，全部入口同时可见。
- 320 首页：人数胶囊与签到按钮无法与 150px Logo 同一水平线，改为右侧上下两枚；Header 仍为两行，高度 185.0；320 非首页为 165.7。
- 已签到长文案在 ≤430 把“挤一挤 · ”压成零宽、保留「累计 N 天」；375/390/430 仍为横向 166，320 为右侧纵向 185。完整文案保留在 DOM 与 aria-label 中。
- 761–1239px：保留两行结构，padding 8→6、行距 8→6、Logo 220→200；Header 146.3→133.3。
- 1240px+：Header 87 不变。

### 3.2 移动菜单

- 补充移动端打开菜单时的 `body.overflow = hidden`，关闭/卸载恢复，保留原有底部面板与遮罩。
- Escape、遮罩、关闭按钮关闭时把焦点交还触发按钮。
- 桌面 hover/点击、当前页识别、社区状态、登录/头像、外部点击关闭全部保留。

### 3.3 Section Banner

- 二级页面 `.brand-banner` 从“强实体”降为 Section Banner：桌面 inset -18/-22 → -12/-16；移动 -13/-12 → -7/-8；圆角 26→20 / 20→16。
- 去掉 2px 暖金底边，改为 1px 低对比描边 + 单层浅接触阴影；保留顶部柔光。
- 标题 h1 尺寸与文案不变；表面变矮 12px，不压缩内容宽度。
- Hero（首页轮播/时光机）保持原品牌深度，不在本轮范围。

## 4. 优化前后数据

| 视口 | Header 前 → 后 | 变化 | 导航行数 | Logo | 头像 y |
| --- | --- | ---: | --- | --- | --- |
| 320 首页 | 230.3 → 185.0 | -45.3 (-19.7%) | 2 | 180→150 | 175.3→134.0 |
| 320 非首页 | 230.3 → 165.7 | -64.6 (-28.1%) | 2 | 180→150 | 175.3→134.0 |
| 375 | 232.3 → 165.7 | -66.6 (-28.7%) | 2 | 180→150 | 177.3→114.7 |
| 390 | 232.3 → 165.7 | -66.6 (-28.7%) | 2 | 180→150 | 177.3→114.7 |
| 430 | 232.3 → 165.7 | -66.6 (-28.7%) | 2 | 180→150 | 177.3→114.7 |
| 768 | 146.3 → 133.3 | -13.0 (-8.9%) | 1 | 220→200 | 93.3→82.3 |
| 1024 | 146.3 → 133.3 | -13.0 (-8.9%) | 1 | 220→200 | 93.3→82.3 |
| 1440 | 87 → 87 | 0 | 1 | 220 | 不变 |

- 首屏内容起点随 Header 前移：375/390/430 前移 66.6px，320 首页前移 45.3px，768/1024 前移 13px。
- 320 首页：人数胶囊与签到按钮在右侧上下排列（不是新增 Header 行），Header 185；375/390/430 默认与已签到均保持横向 166，签到完成不会改变 Header 高度。
- 所有视口水平溢出 `false`；导航项与头像高度 44px；完整中文入口无截断。
- Banner 表面高度（标题 + 上下 inset）：移动端 168.6→156.6（弹幕）、159.4→147.4（评分）；桌面端同步减少 12px。

## 5. 截图

- Header 前后：`artifacts/brand-mobile-v2/{before,after}/{home,danmu,stats,ranking}-<width>-header.png`
- 页面前后：`...-viewport.png`
- 已签到状态：`after/complete-{375,320}-header.png`
- 对比拼图：`artifacts/brand-mobile-v2/compare/header-<width>.png`、`banner-danmu-390.png`、`banner-stats-390.png`
- 度量：`artifacts/brand-mobile-v2/{before,after}/results.json`

## 6. 修改文件

| 文件 | 改动 |
| --- | --- |
| `app/brand-v1.css` | ≤430 两行 Header 布局、Logo/人数/签到合并、320 首页右侧纵向两枚、导航紧凑间距、761–1239 收紧；Section Banner 降为轻接触 |
| `components/site-navigation.tsx` | 移动底部菜单滚动锁；Escape/遮罩/关闭按钮关闭后的焦点归还 |
| `components/home-checkin-pill.tsx` | 已签到文案拆出可压为零宽的“挤一挤 ·”前缀；aria-label、请求、状态与流程不变 |
| `scripts/check-brand-mobile-layout-v2.mjs` | 新增 7 视口 Before/After 度量、Header 预算、Banner、触摸、滚动锁与焦点验收 |
| `scripts/check-brand-multipage-ui.mjs` | Header 高度预算改为上限断言；移动菜单滚动锁断言 |
| `docs/BRAND_V1_MOBILE_V2.md` | 本文 |
| `docs/code-map.md` | 增加移动端 V2 入口 |

前几轮未提交的 `app/home-brand.css`、`app/brand-v1.css`、`components/site-shell.tsx`、页面与文档改动全部保留；本轮未新增依赖、未改 API/数据库/认证。

## 7. 测试与构建

| 检查 | 结果 |
| --- | --- |
| `npm run typecheck` | 通过 |
| `npm run lint` | 通过（0 error；仅 `deploy/community/bot-ingress-runtime.cjs` 既有 unused warning） |
| 单元测试（shell / site-doodles / studio contract / site-navigation） | 4 文件 / 27 用例通过 |
| `PHASE=after node scripts/check-brand-mobile-layout-v2.mjs` | 通过：7 视口 Header 预算、7 个入口、44px 触摸、无溢出、Banner inset/无粗边、相对定位、滚动锁与焦点恢复 |
| `node scripts/check-brand-multipage-ui.mjs` | 通过：14 路由 × 5 视口、当前页、Dropdown、跨路由、登录态、隔离、0 Hydration |
| `PHASE=after node scripts/check-brand-home-migration.mjs` | 通过 |
| `PHASE=after node scripts/check-brand-header-music-ui.mjs` | 通过 |
| `node scripts/check-home-checkin-ui.mjs` | 通过（320/390/1365） |
| `node scripts/check-account-ui.mjs` | 通过 |
| `node scripts/check-danmu-hot-ui.mjs` | 通过 |
| `MAP_UI_URL=http://127.0.0.1:3000 node scripts/check-map-location-ui.mjs` | 通过 |
| `NEXT_PUBLIC_SITE_URL=https://niu123.net npm run build` | 通过（75 路由生成） |

说明：一次连续 HMR 后的开发服务器出现过一次 `data-niu-brand` 的 RSC hydration 缓存告警与一次“Invalid or unexpected token”；干净重启开发服务器后 multipage 全量复跑为 0 Hydration / 0 页面错误，直接加载上海页面 6 次也未复现。生产构建通过。

## 8. 未解决与建议

- 320 首页为 185：Logo 与右侧纵向两枚（人数 + 签到）同排，导航两行；相比 375/390/430 的 166 仍高 19px，因为 290px 内容宽无法让三者全部横排。若必须继续压缩，需要产品确认是否接受纯图标签到或隐藏人数文案。
- 已签到完整文案在 375/390/430 把前缀字号压为 0，仅展示「累计 N 天」，Header 保持 166，不产生横向溢出或高度跳变；320 首页仍为纵向 185。
- 移动端人数胶囊只显示 `🐮 1,234`，完整语义仍保留在 DOM 文本中；如需显示「位」或「人」，需要额外 10–20px 宽度并重新评估 375px。
- 本轮不改 Footer、弹窗/Toast、复杂业务表单、地图画布和独立 Vue 社区。
