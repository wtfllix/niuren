# 三千牛棚 · Brand V1 正式首页有限范围迁移 V1

> 后续更新：共享 Header、导航、签到与音乐样式已提取到 `app/brand-v1.css` 并应用到其他主站页面，详见 [Brand V1 多页面视觉统一 V1](BRAND_V1_MULTIPAGE_V1.md)。本文记录的是该轮改造前的首页局部实现与验收数据。


日期：2026-11-03。范围：正式首页 `/` 的顶部导航、人数统计胶囊、签到按钮外观、首页轮播外围容器，以及首页字体生产化。

本轮**未提交 Git commit、未部署**；未修改业务 API、数据库、媒体清单或视频引用。迁移完成后停止，等待人工验收。

> **后续精修（2026-11-03）**：导航选中光泽、Header 分区与轮播媒体尺寸已在 [首页局部精修 V1](BRAND_V1_HOME_POLISH_V1.md) 中修正。该文档的 §4 轮播尺寸/留白与 §7 五档 Header 截图以精修版为准（媒体区已恢复迁移前宽高，内嵌留白与虚线框已移除）；字体、作用域与业务回归结论继续有效。

依据文档：[Animal Island UI 审计](ANIMAL_ISLAND_UI_AUDIT_V1.md)、[正式首页迁移清单](BRAND_V1_HOME_MIGRATION_CHECKLIST.md)、[导航与上线前验收](BRAND_V1_NAV_PREFLIGHT.md)、[Design Lab 最终交互验收](DESIGN_LAB_FINAL_ACCEPTANCE_V1.md)、[字体实验](DESIGN_LAB_TYPOGRAPHY_V1.md)。

## 1. 结论摘要

- 首页 Chrome 已获得独立的 Brand V1 视觉层，其他页面（商城、账号、地图、榜单、社区、后台）不带作用域，样式与迁移前**逐像素一致**（本次抽检账号/地图/榜单三个共享 Header 页面，差异像素 0）。
- 字体从实验的 6 文件 **3.36 MiB** 改为 3 个按字形裁剪的 WOFF2 子集，首页每次加载 **3 个请求 / 56,096 B**（约 54.8 KiB），并用 `unicode-range` 保证未收录字符自动回退系统字体。
- 导航：44px 高、内容定宽、Cream 浅实体、当前页森林绿实心、单层 3px 森林绿键盘焦点圈；移除了原先的高饱和红块与常驻金色当前页轮廓。
- 签到：只改暖金材质/字体/按压反馈；GET/POST、请求锁、未登录入口、加载/失败/已签到、累计天数与积分通知去重全部保持原状（快速双击只产生 1 次 POST）。
- 轮播：只改外围奶油画框、圆角与边缘厚度、标题/操作区与柔和阴影；`components/moment-replay.tsx` **未改动**，视频状态机、线路、缓冲、失败恢复、可见性与媒体来源不变。
- 标准 `npm run build` 仍在既有 54 个音乐文件缺失的内容门禁处失败，**没有可发布的完整生产产物**；未使用忽略错误的参数，未伪造或删除媒体文件。

## 2. 首页独立视觉作用域

`components/site-shell.tsx` 只在 `pathname === "/"` 时给 Header 容器与 `<main>` 写入 `data-niu-home="v1"`：

- 元素类型保持不变（Header 始终包在同一层 `div` 内，`<main>` 不换结构），因此首页 ↔ 其他页面客户端跳转时不会重新挂载 Header；实测访问登记 POST 不重复（详见 §6.5）。
- 首页样式通过 `app/page.tsx` 引入。按 Next.js 16 自带文档（`node_modules/next/dist/docs/01-app/01-getting-started/11-css.md`）说明，App Router 允许在任意 layout/page/component 引入全局 CSS，但**样式表不会随客户端路由移除**：实测从首页跳到 `/account` 后，71 条 `[data-niu-home]` 规则仍在文档中。隔离实际由属性作用域保证——离开首页后没有任何元素带 `data-niu-home`，规则不命中，也不会触发首页字体请求；账号/地图/榜单截图与迁移前逐像素一致。
- 回退方式：删除 `app/page.tsx` 的两条 CSS 导入，或移除 `data-niu-home` 属性，即可恢复迁移前视觉（本次"迁移前对照截图"就是用同一份 DOM 移除该属性得到的）。
- 未复制 Design Lab 的全局选择器，未导入 Animal Island UI 的全量样式或 Reset；颜色全部引用主站既有 `--paper-light` / `--paper` / `--forest` / `--brass` / `--brass-light` / `--ink` / `--ink-soft`。

## 3. 阶段 0：字体生产化

### 3.1 字重与字形评估

实验页加载了 Nunito 500/700/900 与 Noto Sans SC 400/500/700 六个完整文件。首页实际渲染的 Chrome 文本只有以下角色：

| 角色 | 使用位置 | 需要字重 |
| --- | --- | --- |
| 导航/菜单/签到/轮播标题与按钮 | 中文界面文字 | Noto Sans SC **700** |
| 人数数字、英文与标点 | 人数胶囊计数、`JOIN IN` 等 | Nunito **700 / 900** |
| 正文与动态内容（人物名、留言、弹幕） | 不属于本次字体作用域，继续使用系统中文栈 | 不加载 |

结论：中文 400/500 在首页 Chrome 中没有实际使用场景，Nunito 500 也没有命中元素；只保留 3 个面，不做人工加粗/倾斜（`font-synthesis: none`）。

字形集合由脚本从实际渲染来源提取，而不是按截图手工裁剪：导航/签到/人数/轮播组件源码、`content/site-copy.json`（home、navigation、accessibility）、`content/home-moments.json`、`content/people.json` 的人名。共 **264 个中日韩字符 + 95 个拉丁/标点码位**。

### 3.2 加载方案

- 新增 `scripts/build-home-fonts.mjs`（`npm run fonts:home`）：用 `pyftsubset` 从 `public/design-lab/fonts/island-v1/` 的原始 WOFF2 生成子集，输出 `public/fonts/island-home/*.woff2`、`app/home-brand-fonts.css`（生成文件）和 `manifest.json`（源文件 SHA-256、体积、码位范围）。
- `@font-face` 只声明上述 3 个面，`font-display: swap`，每条都带**精确的 `unicode-range`**。浏览器只从首页 CSS 触发下载；未收录字符不会被该面认领，直接回退到下一个字体。
- 没有把字体放进根布局、没有全站 preload、没有外链 CDN、没有放宽 CSP。
- 字体家族别名沿用实验页的 `Niu Island Nunito` / `Niu Island Noto`，不污染系统字体与 `next/font` 生成的字体。

### 3.3 实际请求与体积

| 文件 | 字重 | 字节 | 实验原始文件 |
| --- | ---: | ---: | ---: |
| `nunito-latin-700.woff2` | 700 | 8,772 | 16,228 |
| `nunito-latin-900.woff2` | 900 | 8,824 | 16,676 |
| `noto-sans-sc-700.woff2` | 700 | 38,500 | 1,172,244 |
| **合计** | | **56,096** | 1,205,148（三源文件） |

- 实验页六文件合计 3,523,256 B（约 3.36 MiB）；本次子集是该实验加载量的 **1.59%**，相对三个源文件缩小 **95.3%**。
- 浏览器实测：每次加载固定 3 个请求、3 个 `200`、合计 56,096 B；五种屏宽一致。Resource Timing 的 `transferSize` 合计约 57 KB（含响应头开销）。`document.fonts` 三个面均 `loaded`。
- 当前部署下 `/fonts/island-home/*` 的响应头是 `Cache-Control: public, max-age=0` + ETag：刷新会重新发起验证请求（实测仍为 200，不是 304），**不能宣称二次访问零请求**；生产 CDN/长缓存策略本轮未配置也未验证。

### 3.4 实际字形来源与回退

使用 Chrome DevTools Protocol `CSS.getPlatformFontsForNode` 验证，而不是只看 `font-family`：

| 节点 | 实际字体 | 说明 |
| --- | --- | --- |
| 导航中文（如"互动"） | `NotoSansSCThin-Bold`（`isCustomFont: true`，2 glyphs） | 自定义 Noto 子集 |
| 人数数字（`1,234`） | `NunitoExtraLight-Black`（`isCustomFont: true`，5 glyphs） | 自定义 Nunito 900 |
| 轮播标题（24 glyphs） | `NotoSansSCThin-Bold` | 自定义 Noto 子集 |
| 生僻字 `𠮷`（注入探针） | `NotoSansCJKsc-Regular`（`isCustomFont: false`） | 未收录 → 系统回退，无豆腐块 |

CDP 返回的是上游字体文件内部家族名（`Noto Sans SC Thin`、`Nunito ExtraLight Black`），与实验报告记录一致；这不表示渲染成了细体，判定依据是 `isCustomFont`、PostScript 名与具体字重文件。

已知边界：真实用户留言/昵称中不在子集里的字符会回退系统字体，可能在同一弹幕层出现混排。留言与弹幕不属于本次字体作用域，这是有意的取舍，不是缺字故障。

### 3.5 布局位移

`PerformanceObserver`（`layout-shift`，忽略 `hadRecentInput`）在首屏加载完成后测得：

| 屏宽 | 迁移前 CLS | 迁移后 CLS（多次运行区间） |
| --- | ---: | ---: |
| 1440 | 0.0055 | 0.006–0.007 |
| 1024 | 0.0084 | 0.008–0.012 |
| 768 | 0.0131 | 0.020 |
| 390 | 0.0961 | 0 |
| 320 | 0 | 0 |

位移来源主要是字体 swap 与 44px 导航高度变化。同一环境下多次运行会有约 ±0.005 的波动（例如 1024px 在 0.008–0.012 之间），因此以上为区间而不是单次精确值。数值是本地 Chromium、无网络节流的结果，**不能当作生产 CLS 指标**，也不能据此宣称公网为 0。

## 4. 阶段 A：正式导航与人数胶囊

修改文件：`app/home-brand.css`（新增，仅样式）、`components/site-shell.tsx`（作用域属性）。

- 导航按钮：44px 高、`padding-inline: 16px`（≤360px 为 12px）、`gap: 8px`（≤360px 为 6px）、13px/700、`white-space: nowrap`，内容定宽并允许换行，不再六等分挤压中文。
- 材质：Cream 渐变面 + 1px 描边 + 2px 底部厚度 + 顶部内高光 + 接触/环境阴影；Hover 上浮 1px、Pressed 下压 1px。
- 当前页：森林绿实心 + 浅色文字，配 Honey 小圆点；**删除常驻金色 outline**，键盘聚焦才是 3px 森林绿外圈（offset 4px）。
- 互动类入口（牛棚社区）从高饱和红块改为 Sage 浅实体 + 森林绿文字，保留"可点击内容"的层级区分。
- 外链保留虚线描边与 `↗`、`target=_blank`、`rel`；当前页仍是 `<span aria-current="page">`；所有入口、社区状态请求、AccountEntry 与真实头像、移动端底部面板结构未改。
- 头像入口：40px → 44×44 圆形浅实体，无普通导航的底部厚度。
- 人数胶囊：Cream 轻实体、1px 描边、2px 厚度；标签低强调，数字森林绿 900（Nunito），保留 `Intl.NumberFormat`、去重注册与 `count === null` 隐藏。

移动端：≤760px 由六等分 Grid 改为内容定宽 Flex 换行，保留六个真实入口与底部面板；390px 时"工具/更多/头像"落在第二行，320px 时四个入口在第一行、三个在第二行，均无横向溢出。

## 5. 阶段 B：签到按钮

修改文件：`app/home-brand.css`（仅样式）。

- 暖金渐变（`#ffe1a0 → #edb95f`）+ 1px 描边 + 2px 厚度 + 顶部高光；Hover 上浮/加厚、Pressed 下压/减薄；键盘焦点 3px 森林绿圈。
- 已签到态改为 Sage 浅实体 + 森林绿文字并保留 Check 图标；加载态骨架、失败提示气泡同步换成品牌材质。
- 未改动 `components/home-checkin-pill.tsx` 一行代码：未登录跳转 `AccountLoginDialog`、GET/POST `/api/account/check-in`、`submittingRef` 请求锁、累计天数、错误重试、`notifyPointReward` 去重全部沿用。
- 没有引入 Lab 的"先确认再签到"弹窗。

## 6. 阶段 C：首页轮播外围

修改文件：`app/home-brand.css`（仅样式）。`components/moment-replay.tsx` 与 `lib/media-sources.ts` 无改动。

- 外围从深色导航条改为奶油画框：`padding: 10px`（≤820px 为 8px）、28px/24px 圆角、1px 描边、3px 厚度、柔和双层阴影；内嵌 4px 虚线"缝线"装饰，位于留白内，不覆盖视频与弹幕。
- 视频舞台内嵌：18px/16px 圆角 + 内侧细边；桌面高度 `clamp(272px, 22.5vw, 333px)`，≤820px 恢复 `aspect-ratio: 16 / 10`。
- 标题区：元信息森林绿 700、标题 Ink 700，长中文按容器省略（补 `grid-template-columns: minmax(0, 1fr)` 修正长标题曾把网格撑出画框的问题）。
- 操作区：`观看原片` 暖金实体、`播放片段` 奶油浮层，均 44px 高、3px 森林绿焦点圈；翻页按钮奶油圆形实体，指示点 Honey 激活。
- 未触碰：`src`/`poster` 选择逻辑、线路切换、加载/卡顿超时、`playbackRate`、可见性与 `prefers-reduced-motion` 自动播放判断、弹幕与评论数据、活动链接。

## 7. 回归与验收结果

脚本：`scripts/check-brand-home-migration.mjs`（迁移前后共用，`PHASE=before|after`）。所有接口在浏览器侧拦截，使用隔离 fixture，不登记真实访问、不签到、不写积分。

### 7.1 五档宽度

| 屏宽 | Header 高（前 → 后） | 导航项高 | 头像 | 轮播圆角 | 横向溢出 | 字体请求 |
| --- | --- | --- | --- | --- | --- | --- |
| 1440 | 87 → 87 | 36 → 44 | 40 → 44 | 26 → 28px | 无 | 3 / 56,096 B |
| 1024 | 148.3 → 152.3 | 36 → 44 | 40 → 44 | 26 → 28px | 无 | 3 / 56,096 B |
| 768 | 142.3 → 146.3 | 36 → 44 | 40 → 44 | 22 → 24px | 无 | 3 / 56,096 B |
| 390 | 218.3 → 232.3 | 38 → 44 | 38 → 44 | 22 → 24px | 无 | 3 / 56,096 B |
| 320 | 223.3 → 230.3 | 38 → 44 | 38 → 44 | 22 → 24px | 无 | 3 / 56,096 B |

320px 已签到（"挤一挤 · 累计 8 天"）时，状态行允许换行：Header 由 230.3 增至 270.3，换取**没有横向滚动**（迁移前同样的长文案会使文档宽度达到 340px）。这是本轮唯一一处主动接受的高度代价。

### 7.2 交互状态

- 鼠标 Hover：`translateY(-1px)`；Pressed：`translateY(1px)`；均在 1440/1024/768 实测断言。
- 键盘焦点：导航与轮播控件均为 `solid 3px rgb(49,94,75)`（森林绿），当前页 `outline-style: none`，无金色常驻圈。
- 组合态：默认、当前页 + Hover、普通项 Hover、普通项 Pressed、普通项 Focus-visible 均在 1440/390 存档（`state-{1440,390}-*.png`）。当前页是 `<span aria-current>`，本身不可聚焦，因此「当前页 + Focus-visible」不适用；焦点圈始终是单层，不被实心当前项吞掉。
- 菜单：桌面点击展开、面板可见、Escape 关闭；移动端底部面板、遮罩、关闭按钮照旧（未改交互逻辑）。
- 减少动画：系统 `prefers-reduced-motion` 下导航位移为 0、轮播图片 `animation-name: none`、过渡时长归零。

### 7.3 业务请求与重挂载

- 首屏 API 集合与迁移前完全一致：`/api/account`、`/api/v1/visitors`、`/api/account/check-in`、`/api/community/status`、`/api/v1/comments`、`/api/announcements/current`、`/api/account/point-notifications`。
- 签到：快速双击只产生 **1 次 POST**，提交中按钮禁用且文案"正在打卡…"，成功后"挤一挤 · 累计 8 天"并禁用；未登录点击打开真实登录对话框。
- 客户端导航首页 → 账号 → 返回：Header 节点数保持 1，访问登记 POST 次数不变（2 次是开发模式 React StrictMode 的双调用，非样式引入）。
- 空状态：人数关闭时胶囊隐藏、Header 不塌陷；无评论时弹幕层为空但容器仍为 `position:absolute; overflow:hidden; z-index:3`；未登录签到入口正常。
- 注释：当前 `content/home-moments.json` 的 7 条影像没有归属人物，评论按 `personId` 过滤后为空、`messages` 也为空，因此弹幕在真实数据下不显示；本轮没有改弹幕样式或数据，弹幕列表计数为 0 是内容状态，不是渲染故障。

### 7.4 共享 Header 隔离

账号 `/account`、地图 `/map`、榜单 `/ranking` 三个页面的 Header 截图与前基线做像素比较：**差异像素 0（0.0000%）**；`hasHomeScope: false`、无 Island 字体面、无 `island-home` 字体请求、导航仍为 36px 高/80px 宽/`rgba(255,250,240,.72)`。

### 7.5 截图

迁移前（基线）：`artifacts/brand-home-before/{1440,1024,768,390,320}-{header,replay,viewport}.png`、`shared-{account,map,ranking}.png`。

迁移后：`artifacts/brand-home-after/{width}-{header,replay-promotion,replay-moment,menu,checkin-complete,viewport}.png`；交互态：`artifacts/brand-home-after/state-{1440,390}-{default,current-hover,item-hover,item-pressed,item-focus-visible}.png`。

同一 DOM 移除作用域的对照（可视为迁移前视觉）：`artifacts/brand-home-after/{1440,390}-header-legacy.png`、`{1440,390}-replay-moment-legacy.png`。

截图均为本地 Chromium 真实渲染，位于被 Git 忽略的 `artifacts/`，不进入提交。

## 8. 构建与质量门禁

| 检查 | 结果 |
| --- | --- |
| `npm run lint` | 0 error，1 个既有 warning（`deploy/community/bot-ingress-runtime.cjs:48` 未使用 `error`），非本轮引入 |
| `npm run typecheck` | 通过（`next typegen` + `tsc --noEmit`） |
| `npx vitest run tests/content.test.ts tests/account-checkin-time.test.ts tests/announcement-ui-contract.test.ts tests/companion-toast-queue.test.ts tests/companion-theme.test.ts` | 5 文件 / 36 项通过 |
| `node scripts/check-home-checkin-ui.mjs` | 通过（见下） |
| `node scripts/check-brand-home-migration.mjs`（PHASE=after） | 通过，5 档宽度 + 隔离 + 空状态 + 减少动画 |
| `git diff --check` | 通过 |
| `npm run build` | **失败**：`verify:content` 报 54 个既有音乐文件缺失，尚未进入编译 |
| `npx next build --webpack`（独立编译，仅作编译证据） | webpack 编译成功（8.6s），随后在页面数据收集阶段因 `lib/music.ts` 的音频存在性校验失败 |

- 没有设置忽略音频的构建参数；没有修改 `content/music.json`；没有伪造或删除媒体文件。
- 独立 webpack 编译成功**不等于**完整生产构建成功，本轮不宣称存在可发布产物。
- 开发预览沿用了工作区既有的 `ALLOW_MISSING_AUDIO_FILES=true` 本地开发标志（迁移前即如此）；该标志不用于生产构建。

关于既有 `check-home-checkin-ui.mjs`：它原先断言"签到按钮必须在人数胶囊右侧同一行"。320px 已签到长文案若强制单行会产生横向滚动，本轮改为允许换行，因此把该断言放宽为"同一行或换到下一行、不重叠、不越界、文档宽度不超过视口"；其余签到流程断言（失败重试、禁用、请求次数、刷新后状态）保持不变。

## 9. 文件清单

修改：

- `components/site-shell.tsx`：仅在首页为 Header 容器与 `<main>` 添加 `data-niu-home="v1"`，保持元素类型稳定以避免重挂载。
- `app/page.tsx`：引入首页字体与主题 CSS（首页路由引入；样式表在离开首页后仍保留，但只有 `data-niu-home` 作用域内生效）。
- `package.json`：新增 `fonts:home` 脚本（无新增依赖）。
- `scripts/check-home-checkin-ui.mjs`：320px 状态行换行的布局断言适配。
- `docs/code-map.md`：登记首页 Brand V1 作用域、字体管线与验收脚本。
- `docs/BRAND_V1_HOME_MIGRATION_CHECKLIST.md`：追加状态说明。

新增：

- `app/home-brand.css`：首页作用域、阶段 A/B/C 全部样式。
- `app/home-brand-fonts.css`：由脚本生成的三条 `@font-face`（含 `unicode-range`）。
- `public/fonts/island-home/{nunito-latin-700,nunito-latin-900,noto-sans-sc-700}.woff2` 与 `manifest.json`。
- `scripts/build-home-fonts.mjs`、`scripts/check-brand-home-migration.mjs`。
- `docs/BRAND_V1_HOME_MIGRATION_V1.md`（本文）。

未修改：`components/site-header.tsx`、`components/site-navigation.tsx`、`components/home-checkin-pill.tsx`、`components/visitor-banner.tsx`、`components/moment-replay.tsx`、`lib/visitor-client.ts`、`app/layout.tsx`、`app/globals.css`。

## 10. CSS Tokens

复用既有品牌变量：`--paper-light`、`--paper`、`--forest`、`--brass`、`--brass-light`、`--ink`、`--ink-soft`、`--font-sans-cn`。

首页作用域内新增语义别名（不写回 `:root`）：`--home-cream`、`--home-cream-light`、`--home-paper`、`--home-sage`、`--home-sage-light`、`--home-forest`、`--home-honey`、`--home-honey-light`、`--home-honey-deep`、`--home-ink`、`--home-muted`、`--home-outline`、`--home-side`、`--home-sage-outline`、`--home-sage-side`、`--home-honey-outline`、`--home-honey-side`、`--home-forest-outline`、`--home-forest-side`、`--home-top-light`、`--home-contact`、`--home-ambient`、`--home-font-ui`、`--home-radius-pill`、`--home-nav-height`、`--home-nav-gap`、`--home-nav-lift`、`--home-nav-drop`、`--home-duration`、`--home-ease`。

## 11. 未解决风险与上线建议

1. **完整生产构建未通过**：54 个既有音乐文件缺失是既有阻塞，与本轮改动无关，但必须先解除才能在资源齐全的工作区重跑标准构建。当前不建议上线。
2. **字体子集需要随文案维护**：修改首页 Chrome 文案后必须运行 `npm run fonts:home`，否则新字符会静默回退系统字体。`scripts/check-brand-home-migration.mjs` 会对导航/计数/标题做实际字形校验，但不能覆盖所有未来文案。
3. **字体子集来源依赖 Design Lab 目录**：生成脚本读取 `public/design-lab/fonts/island-v1/`。若日后清理实验页，需要先把原始 WOFF2 与 OFL 移到稳定目录，否则无法重建子集。
4. **动态内容不套用品牌字体**：用户昵称、留言与弹幕继续用系统中文栈，避免为不可枚举字符维护全量中文子集；这会让"自定义字体 + 系统字体"在同一屏共存，属于有意取舍。
5. **移动端 Header 变高**：390px +14px、320px +7px（已签到长文案时 +47px）。若产品更在意首屏高度，可考虑把头像移到状态行或缩短签到文案，但那会改变 DOM 结构或文案，本轮未做。
6. **跨浏览器与真机未验证**：仅本地 Chromium（含移动视口/触摸模拟），未验证 iOS/Android 真机、Safari、Firefox、真实中文输入法与读屏器；本轮环境未安装 Firefox/WebKit 二进制。
7. **隔离抽检范围有限**：像素对比覆盖账号/地图/榜单三个共享 Header 页面，未穷尽商城、社区、后台与登录态页面。
8. **CLS 数据局部偏高**：768/1024 略高于基线（+0.007 左右），来源为字体 swap 与导航高度；如需进一步压低，可考虑 `size-adjust` 匹配回退字体度量，但需要更多实测。

## 12. 复现

```sh
npm run fonts:home                      # 重新生成首页字体子集与 @font-face
ALLOW_MISSING_AUDIO_FILES=true npm run dev   # 本地开发预览（既有开发标志，不用于生产构建）
PHASE=after node scripts/check-brand-home-migration.mjs
node scripts/check-home-checkin-ui.mjs
npm run lint
npm run typecheck
npm run build                            # 仍会在内容门禁失败（54 个音乐文件缺失）
```
