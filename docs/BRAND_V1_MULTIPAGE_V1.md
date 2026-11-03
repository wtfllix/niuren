# 三千牛棚 · Brand V1 多页面视觉统一 V1
> 后续更新：移动端 Header 与 Section Banner 已进一步收敛（375–430px Header 165.7、320 首页 185、768/1024 133.3），详见 [移动端布局收敛 V2](BRAND_V1_MOBILE_V2.md)。本文中的高度表是当时记录。


日期：2026-11-03。分支：`feat/brand-header-music`（延续前两轮 Header/音乐与首页迁移的未提交改动）。

本轮把 Brand V1 从“仅首页”扩展为主站共享视觉层：统一主站可导航页面的 Header、导航、签到材质、Dropdown、音乐播放器、页面 Banner 与部分内容容器。**不重新设计已确认的首页视觉**；首页轮播与时间轴样式仍只在首页作用域内生效。

## 1. 结论

1. 新增 `app/brand-v1.css` 作为共享主题层，使用 `[data-niu-brand="v1"]` 作用域；原来写在 `app/home-brand.css` 里的共享 Header、导航、签到、Dropdown、音乐规则全部迁出，首页文件只保留轮播与时间轴。首页 Header 在 5 个视口与迁移前逐像素一致。
2. `SiteShell` 对除管理后台和独立工作台外的主站页面写入 `data-niu-brand`，首页额外写入 `data-niu-home`。没有复制多套 Header，也没有把首页内容选择器改成全局选择器。
3. 14 条主站路由 × 5 个视口全部无横向溢出、无 Hydration 错误；当前页选中态、桌面 Dropdown、移动底部面板、键盘 Escape、登录/未登录头像均通过。
4. 页面 Banner 与内容容器按“先审计、再迁移”处理：丹幕、弹幕热榜、行程评分、隐私说明使用奶油 Banner；排行榜、便利贴、弹幕面板、热榜、评分卡、小牛留言卡、企划目录、PUBG 侧栏与地图画框使用较轻的 Brand V1 实体。复杂表单、地图画布、管理后台和独立 Vue 社区不改内容。
5. 管理后台 `/manage` 仍使用旧 Header；`/design-lab`、`/companion`、`/games/merge-calf`、`/danmu/studio` 不挂载共享 Header。

## 2. 路由与组件映射

| 路由 | 页面/组件 | Header | 本轮内容改动 |
| --- | --- | --- | --- |
| `/` | `app/page.tsx`；轮播、时间轴 | 共享 Brand V1（额外 `data-niu-home`） | 不重新设计；只做共享样式抽取，Header 像素一致 |
| `/say` | `components/niuren-note-wall.tsx` | 共享 | 便利贴提交按钮、区块头分隔线 |
| `/ranking` | `components/ranking-board.tsx` | 共享 | 榜单壳、森林工具条、榜单切换、候选项面板、操作按钮 |
| `/map` | `components/niuzai-map/*`、`app/map/map.css` | 共享 | 仅 Header；地图交互画布不改 |
| `/games/shanghai-2026-group` | `components/shanghai-prediction.tsx` | 共享 | 仅 Header；复杂预测表单不改 |
| `/games/shanghai-2026-playoffs` | `components/shanghai-playoff-prediction.tsx` | 共享 | 仅 Header；复杂预测表单不改 |
| `/danmu` | `components/danmu-dashboard.tsx` | 共享 | Banner；`.echo-section`、实时窗口、Top 50 卡、复制按钮 |
| `/danmu/hot` | `components/danmu-hot-board.tsx` | 共享 | Banner；热榜壳、森林标题带、三个榜单 Tab、榜首卡 |
| `/pubg` | `components/pubg-tool.tsx` | 共享 | 侧栏、当前地图按钮、地图画框；地图图片与 marker 数据不改 |
| `/stats` | `components/rating-stats.tsx` | 共享 | Banner；评分列表卡与 hover/focus |
| `/calf-note` | `app/calf-note/page.tsx` | 共享 | 留言卡材质（暖金厚度与柔和投影） |
| `/people` | `components/people-directory.tsx` | 共享 | 搜索面板与人物卡轻实体 |
| `/privacy` | `app/privacy/page.tsx` | 共享 | Banner；章节卡 |
| `/account` | `components/account-controls.tsx` | 共享 | 侧栏、按钮与表单控件已按 [账号页控件 V1](BRAND_V1_ACCOUNT_CONTROLS_V1.md) 迁移；通行证卡面与荣誉弹窗保留原文档语汇 |
| `/community` | `app/community/page.tsx` | 共享（若渲染） | 仅 Header；独立 Vue 社区不在本仓库样式范围 |
| `/kook`、`/voice`、`/games/blind`、`/games/bracket`、`/test/huya` 等 | 各自页面 | 共享 | 仅 Header；内容未专项迁移 |

排除：`/manage/*`（旧 Header）、`/design-lab/*`、`/companion`、`/games/merge-calf`、`/danmu/studio/*`（不渲染共享 Header）、`/games/swing` 与 `/pubg/rangefinder`（独立静态页）。

## 3. 共享主题实现

### 3.1 作用域

- `app/brand-v1.css`：由 `app/layout.tsx` 全局加载，所有规则限定在 `[data-niu-brand]`。
- `app/home-brand.css`：只保留 `[data-niu-home]` 的轮播与时间轴；变量由同一元素上的 `data-niu-brand` 提供。
- `components/site-shell.tsx`：`brandMode = !toolMode && !pathname.startsWith("/manage")`；首页 `homeBrandScope = "v1"`。
- 属性同时写在 Header 包裹、`<main>` 和音乐播放器包裹上；元素类型保持不变，跨路由不会重新挂载 Header/播放器。

### 3.2 Tokens

共享 tokens 保留既有 `--home-*` 命名，避免重写首页内容样式，但已从“首页局部”提升为主站主题：

`Cream / Sage / Forest / Honey`、`--home-radius-pill`、`--home-top-light`、`--home-contact`、`--home-ambient`、`--home-duration`、`--home-ease`、`--home-nav-height/gap/lift/drop`、`--home-font-ui` 与四套材质边缘色。

### 3.3 字体

`app/home-brand-fonts.css` 从首页页面级导入改为根布局全局导入；共享 Header、导航、签到、按钮使用 `--home-font-ui`（Nunito + Noto Sans SC 子集，未收录字形回退系统字体）。正文 `body` 字体不变，避免全站正文换字导致排版回归。

## 4. 共享 Header

| 项 | 结果 |
| --- | --- |
| 底板 | 奶油渐变 + 顶部柔光 + 1px 暖金底边 + 2px 暖金投影 + 接触/环境阴影 |
| 导航 | Cream 默认、Sage 互动入口、Forest 当前页、Honey 签到（首页）、独立头像 |
| Dropdown | 桌面 hover/点击、移动底部面板；`z-index: 72`；Escape 关闭并把焦点交还触发按钮 |
| 当前页 | `/danmu*` → 弹幕；`/pubg` → 工具；`/stats`、`/calf-note` → 更多；互动子页 → 互动；首页 → 主页 |
| 登录态 | 已登录显示“我的账号”，未登录显示“邮箱登录”；社区状态请求保留 |
| 滚动 | Header 仍为 `position: relative`，不新增 sticky/fixed；页面内容按新高度自然下移 |
| 高度 | 1440：87；1024/768：146.34；390：232.28；320：230.28（与首页一致） |

说明：`HomeCheckinPill` 仍按既有产品逻辑只在 `/` 渲染；其他页面不伪造签到入口。共享主题提供 Honey 签到材质，首页保持原签到流程。

## 5. 验证

### 5.1 多页面矩阵

`scripts/check-brand-multipage-ui.mjs` 在 14 条路由 × 5 个视口上生成完成态截图与度量，并在 1440/390 通过移除 `data-niu-brand` 生成迁移前对照：

- 所有路由 × 视口：无横向溢出；Header 高度与首页一致；当前页选中态正确。
- Banner 路由：Banner 伪元素存在，左右边界不越出视口。
- 迁移前后：Header 背景材质不同（完成态为奶油渐变），证明对照有效。
- 交互：桌面 hover 打开、键盘 Enter/Tab/Escape、焦点归还；移动点击打开、遮罩关闭、Escape；跨路由 `/danmu → /say → /` 后当前态正确、访客请求次数不增加。
- 登录/未登录头像标签正确；`prefers-reduced-motion` 下导航位移为 0。
- 隔离：`/manage` 无 `data-niu-brand` 且保持旧 Header；独立工作台无共享 Header。
- 错误：Hydration 与页面错误为空。
- Header 滚动：`position: relative`，滚动后随页面上移，不新增 sticky/fixed 行为。
- 文案区尺寸：Banner 内 h1 在迁移前后宽高完全一致（如 1440 弹幕 790×70.72、隐私 900×67.5），新增伪元素表面不占布局、不压缩内容宽度。

### 5.2 首页回归

- 首页 Header 在 1440/1024/768/390/320 与抽取前逐像素一致（header 裁切区域差异 0）。
- `PHASE=after node scripts/check-brand-home-migration.mjs` 通过。
- `PHASE=after node scripts/check-brand-header-music-ui.mjs` 通过（共享页面断言已更新为 Brand V1 作用域）。

## 6. 测试与构建

| 检查 | 结果 |
| --- | --- |
| `npm run typecheck` | 通过 |
| `npm run lint` | 通过（仅 `deploy/community/bot-ingress-runtime.cjs` 既有 unused warning，0 error） |
| `npx vitest run tests/companion-shell.test.ts tests/site-doodles.test.ts tests/studio-ui-contract.test.ts tests/site-navigation.test.ts` | 4 文件 / 27 用例通过 |
| `node scripts/check-brand-multipage-ui.mjs` | 通过（14 路由 × 5 视口 + 交互 + 隔离） |
| `PHASE=after node scripts/check-brand-home-migration.mjs` | 通过（首页迁移回归，共享页面断言已更新） |
| `PHASE=after node scripts/check-brand-header-music-ui.mjs` | 通过（首页 Header/音乐 + 共享页面材质） |
| `node scripts/check-home-checkin-ui.mjs` | 通过 |
| `node scripts/check-account-ui.mjs` | 通过 |
| `node scripts/check-danmu-hot-ui.mjs` | 通过 |
| `MAP_UI_URL=http://127.0.0.1:3000 node scripts/check-map-location-ui.mjs` | 通过 |
| `NEXT_PUBLIC_SITE_URL=https://niu123.net npm run build` | 通过（内容门禁与 75 个静态/动态路由生成完成） |

构建说明同前：本地 `.env.local` 的 `NEXT_PUBLIC_SITE_URL` 是 localhost，生产构建用真实公网地址覆盖；`public/audio/` 为 Git 忽略的本地媒体，构建前需存在 54 首本地音频。

## 7. 截图索引

- 完成态（14 路由 × 5 视口）：`artifacts/brand-multipage/after/<route>-<width>.png`
- 迁移前（除首页外 13 条路由 × 1440/390）：`artifacts/brand-multipage/before/<route>-<width>.png`
- 交互与隔离：`after/menu-1440.png`、`after/menu-390.png`、`after/cross-route-*.png`、`after/account-{user,guest}.png`
- 前后对比拼图：`artifacts/brand-multipage/compare/<route>-1440.png`、`danmu-390.png`、`stats-390.png`
- 度量：`artifacts/brand-multipage/results.json`

## 8. 未覆盖与边界

- 管理后台、独立 Vue 小牛书、设计实验室、直播伴侣、合成大牛崽、主播工作台不参与共享主题。
- 上海预测两组页面、地图交互画布、复杂表单与支付流程仅统一 Header，不改内容；`/account` 的控件材质见 [账号页控件 V1](BRAND_V1_ACCOUNT_CONTROLS_V1.md)。
- 弹窗/Toast 未做全量材质迁移；仅沿用现有样式，避免影响业务焦点与交互。例外：时间轴事件弹窗已由 [事件弹窗材质补齐 V1](BRAND_V1_EVENT_MODAL_V1.md) 单独迁移。
- Footer 仍保持原深色样式，本轮未纳入范围。
- 未提交 Git commit、未部署。
