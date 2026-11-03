# 三千牛棚 · Brand V1 Header 底板与音乐按钮视觉统一 V1

> 后续更新：共享 Header、导航、签到与音乐样式已提取到 `app/brand-v1.css` 并应用到其他主站页面，详见 [Brand V1 多页面视觉统一 V1](BRAND_V1_MULTIPAGE_V1.md)。本文记录的是该轮改造前的首页局部实现与验收数据。


日期：2026-11-03。分支：`feat/brand-header-music`（从 `feat/brand-v1-home` 新建 worktree，位于被 Git 忽略的 `.local/worktrees/brand-header-music`）。

本轮只精修正式首页 `/` 的两个区域：整条 Header 导航底板、右下角固定音乐播放器。轮播、时间轴、时光机、业务接口、音乐资源与 Header 业务组件结构均未改动。**未提交 Git commit，未部署。**

前置：[正式首页迁移 V1](BRAND_V1_HOME_MIGRATION_V1.md)、[正式首页局部精修 V1](BRAND_V1_HOME_POLISH_V1.md)。

## 1. 结论

1. Header 原来直接使用全局 `.site-header`（`rgba(255,241,215,.88)` + `backdrop-filter: blur(14px)` + 1px 冷灰底边 + 普通投影），没有首页专属底板。本轮在 `app/home-brand.css` 增加 `[data-niu-home] .site-header` 作用域规则，改为奶油色轻实体顶栏：顶部柔和漫反射高光、1px 暖金底边 + 2px 暖金投影组成的 3px 视觉厚度、接触阴影与环境投影。高度、内边距、定位、层级、内部入口全部未动。
2. 音乐播放器原本是全局深蓝材质（`#273b48` + 薄荷绿点缀 + 4px/5px 硬偏移金色投影），且渲染在 `[data-niu-home]` 作用域之外。本轮只把播放器容器也纳入同一作用域包裹，并将材质换成与 Brand V1 导航一致的森林绿 + 暖金：顶部柔光、内侧反射、2px 暖金底边、独立奶油图标圆、200ms 抬升/下压反馈。展开面板沿用同一材质，栅格、尺寸、字体层级与交互逻辑不变。
3. 改造仅影响 `/`：其他共享 Header 页面不带 `data-niu-home`，Header 与音乐按钮保持原样。像素对比确认差异只落在 Header 区域和右下角音乐按钮区域。

## 2. 改动文件

| 文件 | 改动 |
| --- | --- |
| `app/home-brand.css` | 新增「阶段 E」约 280 行：Header 底板与音乐播放器材质，全部限定在 `[data-niu-home]` 下 |
| `components/site-shell.tsx` | 音乐播放器外层增加与 Header 相同的 `<div data-niu-home={homeBrandScope}>` 包裹；元素类型恒定，仅切换属性 |
| `scripts/check-brand-header-music-ui.mjs` | 新增专项验收脚本（改造前后截图、布局度量、下拉菜单、音乐状态、隔离检查） |
| `tests/studio-ui-contract.test.ts` | 同步 `SiteShell` 结构契约：Header 与音乐播放器都使用同一作用域包裹；其中 Header 断言是 Brand V1 迁移后遗留的过期断言，本轮一并修正 |
| `docs/code-map.md` | 首页条目补充本专项脚本与文档；说明音乐容器也携带首页作用域 |

没有新增 UI 组件库、没有新增设计 token 文件；颜色、圆角、时长优先引用 `app/home-brand.css` 已有的 `--home-*` 变量（`--home-forest-outline`、`--home-honey-deep`、`--home-honey`、`--home-cream`、`--home-nav-lift/drop`、`--home-duration`、`--home-ease` 等）。

## 3. 材质规范

### 3.1 Header 底板

| 角色 | 实现 |
| --- | --- |
| 主体 | `linear-gradient(180deg, #fffcf4 → #fbf3e3 → #f6ebd7)` 奶油白，近实体非玻璃 |
| 顶部高光 | `radial-gradient(150% 190% at 50% -58%, rgba(255,254,249,.9) → 透明)` + `inset 0 1px 0 rgba(255,255,255,.92)` |
| 底边厚度 | `border-bottom-color: #e2c992`（1px，沿用原 border 宽度）+ `0 2px 0 #e2c992`，合计 3px，不占布局 |
| 接触阴影 | `0 7px 14px -9px rgba(77,59,35,.24)` |
| 环境投影 | `0 22px 44px -32px rgba(59,45,25,.28)` |
| 连续性 | 无左右圆角、无额外内边距、无绝对定位；整条横向连续 |
| 层级 | 保留原 `z-index: 40` 与下拉面板 `z-index: 72`；`backdrop-filter` 在首页置为 `none`，不参与层级/定位 |

Header 的视觉深度低于内部导航按钮：按钮有 1px 描边 + 2px 侧壁 + 接触/环境阴影，底板只有一条低对比暖金边和柔和投影。

### 3.2 音乐播放器

| 角色 | 实现 |
| --- | --- |
| 主体 | 森林绿 `linear-gradient(152deg, #3d7059 → #315e4b 52% → #27483a)` |
| 顶部高光 | `radial-gradient(130% 150% at 20% -22%, rgba(255,255,255,.3) → 透明)` |
| 内侧反射 | `inset 0 1px 1.5px rgba(255,255,255,.26)` + `inset 0 -1px 2px rgba(12,32,24,.24)` |
| 底边厚度 | `0 2px 0 var(--home-honey-deep)`；Hover 3px、Pressed 1px |
| 接触/环境投影 | `0 6px 13px -6px`、`0 18px 36px -22px` 森林暗色低透明 |
| 图标圆 | 34px 奶油实体圆，只保留 ♫ 图标、不保留中心装饰点；独立内高光与投影，尺寸与旋转动画不变 |
| Hover / Pressed | `translateY(-1px)` / `translateY(1px)`，200ms `cubic-bezier(.4,0,.2,1)`，与导航按钮同节奏 |
| 键盘焦点 | 3px `#315e4b` 外圈、4px offset；面板内控件用暖金焦点圈 |
| 展开面板 | 同一森林材质 + 2px 暖金底边；播放键、当前来源、进度/音量强调色改为暖金；栅格与尺寸不变 |

## 4. Header 高度与布局前后对比

在 1440 / 1024 / 768 / 390 / 320 五个视口实测（`scripts/check-brand-header-music-ui.mjs`，同一隔离 fixture）：

| 视口 | Header 高度（前 → 后） | `header-inner` 高度（前 → 后） | Logo | 签到按钮 | 头像 | 导航项 |
| --- | --- | --- | --- | --- | --- | --- |
| 1440 | 87 → 87 | 86 → 86 | 220×77.34 不变 | 36px 不变 | 44px 不变 | 尺寸/坐标完全一致 |
| 1024 | 146.34 → 146.34 | 145.34 → 145.34 | 220×77.34 不变 | 36px 不变 | 44px 不变 | 完全一致 |
| 768 | 146.34 → 146.34 | 145.34 → 145.34 | 220×77.34 不变 | 36px 不变 | 44px 不变 | 完全一致 |
| 390 | 232.28 → 232.28 | 231.28 → 231.28 | 180×63.28 不变 | 36px 不变 | 44px 不变 | 完全一致 |
| 320 | 230.28 → 230.28 | 229.28 → 229.28 | 180×63.28 不变 | 36px 不变 | 44px 不变 | 完全一致 |

- 所有视口 `navItems` 的宽高与 x/right 坐标前后一致；五个视口的水平溢出均为 `false`（打开菜单后仍为 `false`）。
- 音乐按钮固定位置与尺寸不变：1440/1024/768 下均为 `123×48`，位置分别为 `(1297,932)`、`(881,932)`、`(625,932)`；390/320 下按原规则隐藏。
- 新增的音乐包裹 `<div>` 高度为 0（唯一子元素为 `position: fixed`），不参与文档流，不产生布局偏移。
- 首页迁移脚本记录的 CLS：1440 / 1024 / 768 / 390 前后完全一致（0.0044 / 0.0119 / 0.0168 / 0.0287）；320 两次测量为 0.0277 → 0.0304（差 0.0027，远低于 0.1 的“良好”阈值），同一视口 Header 与全部入口几何值完全一致，未发现新的偏移来源。

## 5. 下拉菜单层级与交互

五个视口均通过：

| 检查项 | 结果 |
| --- | --- |
| 面板位置 | ≥768 为 `position: absolute`，≤390 为 `position: fixed` 底部面板（与改造前一致） |
| 层级 | `z-index: 72`，位于 Header 之上 |
| 命中测试 | 面板顶部中心 `elementFromPoint` 落在面板内部 |
| Header 底边 | 左侧 10% 处 `elementFromPoint` 命中 Header 本身，暖金投影不拦截点击 |
| 关闭 | `Escape` 关闭，焦点返回触发按钮 |
| 溢出 | 打开菜单后无新增横向滚动 |

桌面面板顶部与 Header 底边的原有 13px 避让未变；面板覆盖 Header 底边的一部分属于改造前既有行为。

## 6. 音乐播放器状态验证

在 1440 / 1024 / 768（可见视口）实测：

| 状态 | 结果 |
| --- | --- |
| 收起按钮 | 默认、Hover（-1px、金色边 3px）、Pressed（+1px、金色边 1px）、键盘 Focus（3px 森林绿圈）均正常 |
| 展开面板 | 默认进入网易云外链；切回「本站音频」后显示完整控制面板，尺寸 `380×591.34`（外链态）保持不变 |
| 播放 | 点击播放后 `aria-label` 变为「暂停」，唱片 `is-playing` 旋转态出现，进度与时长正常更新 |
| 暂停 | 再次点击后 `aria-label` 恢复「播放」，唱片停止旋转 |
| 随机切换 | 点击下一首后曲目变化（如 挚友 → 寂寞沙洲冷） |
| 播放列表 | 54 首，`aria-expanded="true"`，当前行高亮 |
| 收起 | 面板收起后固定按钮重新出现 |
| 错误/加载 | 未改动播放/线路切换/错误状态代码；面板错误文案保留并适配森林底色 |

## 7. 样式隔离

- `/account`、`/map`、`/ranking` 三个共享 Header 页面：均无 `[data-niu-home]`，Header 计算样式仍为 `rgba(255,241,215,.88)` + 原阴影，音乐按钮仍为 `#273b48`，未加载 Island 字体。
- 首页与其他页面之间切换时，Header 与音乐包裹始终为同一元素类型，仅切换属性，不会重新挂载播放器。
- 像素对比（`-viewport.png` 前后对比，阈值 18/765）：差异像素只出现在 Header 区域与右下角音乐区域，正文、轮播、时间轴区域为 0 差异。

| 视口 | Header 区域差异 | 音乐区域差异 | 其他区域差异 |
| --- | ---: | ---: | ---: |
| 1440 | 59,688 | 6,267 | 0 |
| 1024 | 73,687 | 6,261 | 0 |
| 768 | 50,812 | 6,261 | 0 |
| 390 | 34,377 | 0（按原规则隐藏） | 0 |
| 320 | 25,732 | 0（按原规则隐藏） | 0 |

## 8. 测试与构建

| 检查 | 命令 | 结果 |
| --- | --- | --- |
| 类型 | `npm run typecheck` | 通过 |
| Lint | `npm run lint` | 通过（仅 `deploy/community/bot-ingress-runtime.cjs` 既有 unused warning，0 error） |
| 单元测试 | `npx vitest run tests/companion-shell.test.ts tests/site-doodles.test.ts tests/studio-ui-contract.test.ts` | 3 文件 / 21 用例通过 |
| Header + 音乐专项 | `PHASE=after node scripts/check-brand-header-music-ui.mjs` | 通过（布局、菜单、音乐状态、隔离、无 Hydration 错误） |
| 首页迁移回归 | `PHASE=after node scripts/check-brand-home-migration.mjs` | 通过（导航、签到、轮播、字体、减少动画、无 Hydration 错误） |
| 生产构建 | `NEXT_PUBLIC_SITE_URL=https://niu123.net npm run build` | 通过（`verify:content` 54 首音乐齐全，编译成功，路由表生成完成） |

说明：本地 `.env.local` 的 `NEXT_PUBLIC_SITE_URL=http://localhost:3000` 会被生产构建的环境校验拒绝，因此构建时用真实公网地址 `https://niu123.net` 作为环境变量覆盖，没有修改任何仓库配置文件。`public/audio/` 属于 Git 忽略的本地媒体目录，worktree 中从主工作区复制了 54 首本地音频后内容门禁才可通过；缺少这些本地文件时 `verify:content` 仍会按既有设计报错。

## 9. 截图索引

截图位于被 Git 忽略的 `artifacts/`：

- Header 前后：`artifacts/brand-header-music/{before,after}/header-{1440,1024,768,390,320}.png`
- 音乐按钮：`.../music-{launcher,hover,pressed,focus,corner}-<width>.png`
- 音乐面板：`.../music-{panel,panel-native,playing,playlist,control-focus}-<width>.png`
- 下拉菜单：`.../menu-<width>.png`
- 共享页面隔离：`.../shared-{account,map,ranking}-1440.png`
- 首页迁移回归：`artifacts/brand-home-{before,after}/`
- 前后对比拼图：`artifacts/brand-header-music/compare/{header-1440,header-768,header-390,header-320,music-launcher,music-hover,music-panel}.png`
- 度量 JSON：`artifacts/brand-header-music/{before,after}/results.json`

## 10. 未做与未验证

- 未提交 Git commit、未部署、未改动轮播/时间轴/时光机/API/数据库/音乐资源。
- 未运行完整 E2E 回归套件（本轮为 CSS + 外壳包裹修改，已按 L2 定向验证首页与三个共享页面）。
- 视觉验收基于 Chromium（Playwright）1× DPR；Safari/Firefox 的渐变与阴影渲染未单独截图。
