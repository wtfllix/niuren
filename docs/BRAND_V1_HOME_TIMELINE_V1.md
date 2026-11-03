# 三千牛棚 · Brand V1 首页时间轴材质升级 V1

日期：2026-11-03。范围：正式首页时间轴的背景、拍立得、图钉、连接线、年份与少量手绘装饰。

本轮**未提交 Git commit、未部署**；只改首页作用域样式 `app/home-brand.css`，未改 `components/timeline-explorer.tsx`、时间轴数据、照片、日期、链接、排序或交互逻辑。

前置：[正式首页迁移 V1](BRAND_V1_HOME_MIGRATION_V1.md)、[首页局部精修 V1](BRAND_V1_HOME_POLISH_V1.md)。

## 1. 结论

- 时间轴从「近白底 + 硬金影拍立得」升级为「奶油纸面 + 轻实体照片纸」，与首页 Brand V1 的 Cream Surface、Honey/Forest 保持一致。
- **布局零漂移**：16 个节点、卡片尺寸、旋转角、图钉、年份标签、收尾标签的坐标与基线逐项断言一致；SVG 路径 `d` 字符串完全相同；照片尺寸与裁剪未变（未触碰 `object-fit` / `aspect-ratio` / padding）。
- 交互未改：Hover 仍为原有抬升 + 回正 + 1.025 缩放，键盘焦点仍是 3px 实心外圈，点击仍打开事件弹窗（Escape 可关闭）。
- 新增手绘叶子与星芒只出现在左右留白，≥900px 才显示，不覆盖照片、年份或路径。

## 2. 改动前审计

组件：`components/timeline-explorer.tsx`。节点坐标由 `buildPoints()` 公式生成（`x = 500 + 270·sin(i·1.45 − 1.02)`，`y = 190 + i·390`），舞台高度 `190×2 + (n−1)×390`，16 个事件 → 桌面 6230px、390px 视口 5528px、320px 视口 4938px。

样式来自 `app/globals.css` 的多层覆盖（`.timeline-stage` 在 104/839/897/1919/1960 行附近，`.polaroid` 在 130/843/906/1923 行附近）。改动前的最终生效值：

| 部件 | 改动前 |
| --- | --- |
| 舞台 | 1px `rgba(39,51,74,.45)` 描边、34px 圆角、`rgba(255,250,240,.5)` 近白底 + `--paper-surface` 纹理、纸面阴影 + 上下内高光 |
| 拍立得 | `#fffaf0` 纸面、1px `rgba(72,61,43,.18)` 边、`5px 7px 0 rgba(244,173,67,.62)` 硬金影 + 环境影 |
| 图钉 | 16×16、1.5px `var(--ink)` 边、纯 `var(--stamp)` 红、`1px 1px 0` 硬影 |
| 路线 | `#447d72` 4px、未来段 6/8 虚线 |
| 年份 | 68px KaiTi、`rgba(236,101,93,.12)` |
| 收尾标签 | `#ffe5a5` 底、1px 边 |

尺寸基线（1440 / 1024 / 768 / 390 / 320）：

| 视口 | 舞台 | 首卡（节点） | 拍立得 bbox | 图钉 | 年份 | 收尾标签 |
| --- | --- | --- | --- | --- | --- | --- |
| 1440 | 1180×6230 | 320×311.5 | 329.63×321.4 | 16.49 | 2024 / 2026 | 176.15×34.1 |
| 1024 | 976×6230 | 276.5×287.4 | 285.09×287.39 | 16.49 | 同上 | 176.15×34.1 |
| 768 | 720×6230 | 240×258.9 | 247.78×258.91 | 16.49 | 同上 | 176.15×34.1 |
| 390 | 360×5528 | 294×292 | 303.03×301.09 | 16.49 | 同上 | 146.21×29.86 |
| 320 | 290×4938 | 232×246.4 | 231.41×246.42 | 16.49 | 同上 | 146.21×29.86 |

路径基线：1440px 下 bbox `230.62, 8, 535.31×6032`，`d` 路径长度与曲线不变。

## 3. 材质方案

### 3.1 背景

`.timeline-stage` 只换 `background` / `border-color` / `box-shadow`，不碰高度、圆角、定位与 overflow：

1. 左上漫反射：`radial-gradient(64% 34% at 8% 0%, rgba(255,255,255,.5) → 0)`。
2. 右下暖色环境暗部：`radial-gradient(58% 30% at 96% 100%, rgba(186,138,82,.18) → 0)`；另加右缘 6% 暖调，避免 6230px 高的舞台只有最底部能看到暗部。
3. 右缘暖调：`linear-gradient(90deg, rgba(255,255,255,.3), 0 20%, 0 80%, rgba(186,138,82,.06))`。
4. 纸纹：`repeating-linear-gradient(0deg, rgba(119,94,55,.024) 0 1px, transparent 1px 4px)`。
5. 纸面底色：`linear-gradient(168deg, #fdf5e6 0%, #f8efdd 48%, #eee0c6 100%)`。

描边改为 1px `rgba(203,187,158,.9)`（同宽度，只换色，避免布局变化），阴影为 `inset 0 1px 0` 高光 + `inset 0 -1px 0` 暖暗边 + `0 3px 0 var(--home-side)` 薄厚度 + `0 26px 54px -36px` 柔和外影。没有粗重内边框，也没有森林绿大块背景。

### 3.2 拍立得

- 纸面：`linear-gradient(172deg, #fffefa 0%, #fdf7ea 60%, #f6ebd6 100%)`。
- 顶部细高光：`inset 0 1px 0 rgba(255,255,255,.95)`。
- 底部薄纸板：`inset 0 -2px 0 rgba(203,175,128,.32)` + `0 2px 0 rgba(216,198,164,.78)`。
- 接触阴影：`0 3px 4px -2px rgba(70,52,30,.24)`；环境投影：`0 20px 34px -22px rgba(70,52,30,.44)`。
- Hover 仅替换阴影并把抬升做得更柔；位移、旋转回正、缩放沿用原规则。
- 未改 `padding`、`border-width`、`border-radius`、`aspect-ratio`、`object-fit` 与照片滤镜。

### 3.3 图钉与连接线

- 图钉保持 16×16 与红色识别：`radial-gradient(circle at 34% 26%, #ffd8c8, #f18d78 26%, #cf6353 58%, #a24437)`，1px `rgba(110,40,33,.5)` 暖边，加 `inset 0 -1px 1px` 与短投影；没有放大尺寸。
- 路线只换颜色与虚线节奏：主路径 `#3f7365`、未来段 `rgba(63,115,101,.52)` + `7 9`；路径数据、节点坐标、时间顺序未动。

### 3.4 年份与装饰

- 年份：低饱和暖珊瑚 `rgba(192,116,92,.22)`（原 `rgba(236,101,93,.12)`），品牌字体 700、`text-shadow: 0 1px 0 rgba(255,255,255,.6)`，仅提升背景层可读性，不抢照片。
- 装饰：一张手绘叶子（鼠尾草描边 `#7f9a86`）与一个暖金星芒（`#c09a5e`），以内联 SVG data URI 放在舞台 `::before`，`pointer-events:none`、`z-index:0`、`opacity:.5`；位置为左上留白与左下留白，≥900px 显示，≤899px 关闭（768px 时首卡左侧只剩约 75px，装饰会压到照片）。
- 未使用 Emoji，未新增信息模块，整体排列节奏不变。

## 4. 布局零漂移证据

`scripts/check-home-timeline-ui.mjs`（`PHASE=before` 记录基线，`PHASE=after` 对比）在 1440/1024/768/390/320 五个宽度断言：

- 舞台宽高、16 个节点 rect、每个拍立得 rect 与 `--card-tilt`、每个图钉 rect、每处年份 rect、收尾标签 rect：与基线误差 < 0.05px；
- `.timeline-line-progress` 的 `d` 字符串完全相等；
- 页面无横向溢出；卡片揭示（`is-visible`）仍正常触发。

本轮全部通过（脚本 exit 0）。因此「照片尺寸、裁剪、旋转、图钉位置、路径连接、区域高度」均未发生漂移。

## 5. 验收

| 项 | 结果 |
| --- | --- |
| 1440 / 1024 / 768 / 390 / 320 | 无横向溢出；舞台高度 6230 / 6230 / 6230 / 5528 / 4938 与基线一致 |
| Hover | 卡片抬升 5.7–6.5px（沿用原 transform），阴影柔和加深 |
| 键盘焦点 | `solid 3px` 外圈、offset 5px（原样保留） |
| 点击卡片 | 事件弹窗正常打开，Escape 关闭 |
| 减少动画 | 节点 `opacity: 1`、卡片保留 `rotate(-1.8deg)`、过渡 1e-05s、揭示计数 0（与基线一致） |
| 背景可读性 | 卡片纸面比舞台更亮、正文 Ink、日期与标题对比不受影响；背景仅低对比渐变与纸纹 |
| 其他页面 | 时间轴只在首页渲染；`[data-niu-home]` 作用域外无命中 |
| 首页其他区域 | `check-brand-home-migration.mjs` 复跑通过（Header/轮播/签到/隔离不受影响） |
| lint / typecheck | 0 error（1 个既有 warning）/ 通过 |
| 生产构建 | **失败**：`verify:content` 报 54 个既有音乐文件缺失，未进入编译；未使用忽略参数 |

截图（`artifacts/brand-timeline/`，Git 忽略）：

- 升级前：`before/{1440,1024,768,390,320}-timeline-{top,mid}.png`、`-polaroid.png`、`-polaroid-hover.png`、`-polaroid-focus.png`、`reduced-timeline.png`；尺寸基线 `before/measure.json`。
- 升级后：`after/` 同名文件与 `after/measure.json`。

## 6. Design Tokens

复用：`--paper-light`、`--paper`、`--paper-deep`、`--forest`、`--brass`、`--brass-light`、`--ink`、`--ink-soft`、`--font-sans-cn`，以及首页作用域的 `--home-cream`、`--home-cream-light`、`--home-ink`、`--home-side`、`--home-outline`、`--home-top-light`、`--home-font-ui`。

本轮局部取值（未写回 `:root`）：纸纹 `rgba(119,94,55,.024)`、纸面 `#fdf5e6 / #f8efdd / #eee0c6`、暖环境 `rgba(186,138,82,.18)`、卡片纸 `#fffefa / #fdf7ea / #f6ebd6`、纸板边 `rgba(216,198,164,.78)`、图钉 `#ffd8c8 / #f18d78 / #cf6353 / #a24437`、路线 `#3f7365`、年份 `rgba(192,116,92,.22)`、叶子 `#7f9a86`、星芒 `#c09a5e`。

## 7. 文件

修改：

- `app/home-brand.css`：新增「阶段 D 首页时间轴材质」段（背景、卡片、图钉、路线、年份、收尾标签、装饰、移动端与窄桌面降级）。
- `docs/code-map.md`：时间轴样式归属补充 `app/home-brand.css`、验收脚本与新文档。

新增：

- `scripts/check-home-timeline-ui.mjs`：时间轴几何基线 / 对比 / 交互 / 减少动画检查。
- `docs/BRAND_V1_HOME_TIMELINE_V1.md`：本文。

未修改：`components/timeline-explorer.tsx`、`components/timeline-event-modal.tsx`、`content/timeline-events.json`、任何照片或路径数据。

## 8. 未解决与风险

1. 叶子/星芒只在 ≥900px 显示；768px 及更窄的空隙不足以放置装饰。
2. 右下暖色暗部只在舞台最底部完整呈现（舞台高 6230px），滚动中主要靠右缘 6% 暖调感知；若希望更明显，需要改成随视口的固定渐变，本轮未做。
3. 年份仍是低对比背景层（alpha .22）；若要求更强的信息可读性，需另定与照片的层叠规则。
4. 未做 Firefox / Safari / 真机验证（本机仅 Chromium 与移动视口模拟）。
5. 完整生产构建仍被既有 54 个音乐文件缺失阻塞，不能上线。
6. 时间轴卡片使用 IntersectionObserver 揭示；在减少动画模式下列表直接可见，本轮未改变该逻辑。

## 9. 复现

```sh
ALLOW_MISSING_AUDIO_FILES=true npm run dev
PHASE=before node scripts/check-home-timeline-ui.mjs   # 生成基线
PHASE=after  node scripts/check-home-timeline-ui.mjs   # 对比并断言零漂移
PHASE=after  node scripts/check-brand-home-migration.mjs
npm run lint
npm run typecheck
npm run build   # 仍在内容门禁失败（54 个音乐文件缺失）
```
