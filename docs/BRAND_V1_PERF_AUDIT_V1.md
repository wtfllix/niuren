# 三千牛棚 · Brand V1 首页视觉性能专项审计 V1

日期：2026-11-03。范围：首页时间轴、拍立得、路径与滚动逻辑、多层阴影、背景纹理、滤镜、轮播视频、图片解码、React 滚动重渲染。

本轮**未提交 Git commit、未部署**；未修改业务 API、数据库或数据结构；未删除或简化任何已确认的品牌材质。

## 1. 方法与边界（先说明可信度）

- **构建**：标准 `npm run build` 仍失败于 `verify:content` 的 54 个既有音乐文件缺失，**没有可发布的生产产物**。为获得与开发模式不同的性能环境，另做了一次**诊断构建**：`ALLOW_MISSING_AUDIO_FILES=true next build --webpack` + `next start`。该构建跳过了内容门禁，**只用于性能诊断，不代表可发布结果**，也未修改清单、未伪造文件。
- **浏览器**：Playwright Chromium headless（软件合成，没有真实 GPU）。滚动帧率、光栅化成本与真机 GPU 不完全等价；本文所有 FPS 只用于**相对比较**，不作为线上指标。
- **负载**：桌面 1440×900 DPR1 / 移动模拟 390×844 DPR3 + CDP CPU 4× 节流；每轮先预热 4s，再从时间轴上方 120px 处用同一路径、2.5s 内滚到文档底部；每组重复 3 次取中位（个别组 5 次）。
- **结论边界**：在本机 headless 环境里**未能复现掉帧**（全部 p95 = 16.7ms、>50ms 长帧 0）。因此本轮以「主线程帧预算占用、每帧工作量、样式/布局/绘制开销」定位瓶颈，而不是伪造 FPS 下降。

## 2. 基线

| 指标 | 桌面 1440 | 移动 390（DPR3 / 4×） |
| --- | ---: | ---: |
| 平均 FPS / p95 | 60.2 / 16.7ms | 60.5 / 16.7ms |
| 长帧（>50ms） | 0 | 0 |
| 滚动期间 Task | 125ms | 326ms |
| 其中 Script | 20ms | 96ms |
| 其中 Style | 7.2ms | 24.5ms |
| 其中 Layout | 4.2ms | 1.7ms |
| 合成层数 | 51 | 5 |
| 图片请求 / 传输 | 13 / 277KB | 15 / 559KB |
| DOM 图片数 | 20 | 20 |

（上表为优化后基线；优化前的移动端 Script 为 **923.6ms**、Task **1170.7ms**，见 §4。）

**判断**：滚动期间主线程占用约 5%（桌面）到 13%（移动 4× 节流），没有任何长任务；掉帧不是由大面积重排或长脚本导致。

## 3. 分组隔离实验（A–E）

为避免把「全部关掉」的收益归因给某一种材质，每次只关闭一组，并让滚动手势与滚动距离保持一致；材质组的滚动路径动画被**恒定关闭**（`getScreenCTM` 返回 null），排除每人每帧 SVG 计算的干扰。

| 组 | 关闭内容 | 桌面 Task / Style | 移动 Task / Style |
| --- | --- | ---: | ---: |
| 基线 | — | 81ms / 4.7ms | 221ms / 2.0ms |
| A | 背景渐变、纸纹、舞台阴影 | 83ms / 4.3ms | 253ms / 2.6ms |
| B | 拍立得阴影/纸面、图钉 | **177ms** / 4.7ms | 259ms / 2.5ms |
| C | `filter`、`backdrop-filter` | 83ms / 4.6ms | 230ms / 1.6ms |
| D | 时间轴滚动路径动画 + 节点过渡 | 71ms / 0.7ms | 253ms / 2.8ms |
| E | 轮播图片/弹幕动画 | 60.4fps、Task 21.6ms（视频播放）vs 18.5ms（暂停） | 未单独测 |

**B 组异常**（必须如实记录）：关闭拍立得阴影后，桌面 5 次重复的 Task 为 `178, 173, 86, 182, 83`，基线为 `91, 81, 87, 82, 85`；Style/Layout 与层数完全一致。也就是说**去掉阴影反而让主线程更忙**，且呈双峰分布。可能的解释是阴影层被移除后卡片不再独立合成、滚动时父层重绘增加，但本轮没有 trace 级证据，不能下定论。

**结论**：A/C 与基线在噪声内；B 的差异方向与「阴影拖慢滚动」相反；**没有证据表明本轮新增的纸张纹理、多层阴影或滤镜是主线程掉帧的原因**。因此不建议为了性能删除这些材质。

## 4. 真正的主要开销：滚动驱动的 SVG 路径动画

滚动时主线程唯一的大块工作是 `components/timeline-journey-traveler.tsx` 的 `draw()`：

- 每个滚动帧（实际约 2 次/帧）查询 3 条 `[data-journey-segment]`，对 6000px 长的路径重复调用 `getTotalLength()` / `getPointAtLength()`；
- 每帧读取 `journey.getBoundingClientRect()`、`traveler.getBoundingClientRect()`、`machineButton.getBoundingClientRect()`（在写入样式之后读取，会强制同步布局）；
- 每帧写 3 条路径的 `stroke-dashoffset`/`opacity` 与小车 `left/top`，2.5s 内产生 **834 次风格写入**。

证据（移动 390 / DPR3 / 4× 节流，2.5s 滚动）：

| 指标 | 基线 | D 组（关闭该动画） | 差值 |
| --- | ---: | ---: | ---: |
| SVG 几何调用 | 1216 | 0 | −1216 |
| 样式写入（MutationObserver） | 834 | 4 | −830 |
| Script | 923.6ms | 66.4ms | **−857ms（−93%）** |
| Task | 1170.7ms | 292.3ms | −878ms |

即：滚动期间 **约 93% 的脚本时间**来自这段与材质无关的既有路径动画，而不是 Brand V1 的纸张/阴影/滤镜。

## 5. 已实施的优化（不改变任何视觉）

`components/timeline-journey-traveler.tsx`：把路径几何从「每帧重算」改为「按弧长采样缓存 + 线性插值」。

- 新增 `samplePathGeometry()`：每条路径首次使用时采样 240 个点并缓存 `getTotalLength()`；
- 新增 `pointAtDistance()`：用相邻采样点线性插值替代每帧的 `getPointAtLength()`；
- 缓存随 `resize` 与断点变化失效重建；
- 路径数据、样式写入、遮挡判断、intro 动画与减少动画逻辑全部保持原样。

优化后（同一构建、同一路径、2.5s 滚动）：

| 指标 | 优化前（移动 4×） | 优化后（移动 4×） | 变化 |
| --- | ---: | ---: | ---: |
| SVG 几何调用 | 1216 | 3 | −99.8% |
| Script | 923.6ms | 114.3ms | **−87.6%** |
| Task | 1170.7ms | 329.1ms | **−71.9%** |
| FPS / p95 | 60.5 / 16.7ms | 60.5 / 16.7ms | 不变（本机未掉帧） |

桌面（1×）优化后：Script 19.4ms、Task 106.4ms；关闭该动画后为 15.6ms / 76.5ms——剩余差异已接近 harness 噪声。

**视觉验证**：在 10 个滚动位置（0/400/900/1400/2200/3200/4200/5200/6200/7000）对比优化前后小车的位置与遮挡状态，最大偏差 **0.6px**（0.0–0.6px），`data-traveler-occluded` 状态完全一致；时间轴几何断言（`scripts/check-home-timeline-ui.mjs`，`PHASE=after`）在优化后的构建上仍然全部通过。

## 6. 视觉回归

- 时间轴材质 CSS 本轮**零改动**；`check-home-timeline-ui.mjs` 的 5 档几何断言通过。
- 优化前后时间轴截图差异：1440 top 0.185%、1440 mid 0.457%、390 top 0.681%、768 mid 0.458%；同一构建重复截图为 **0.000%**。差异集中在卡片边缘与路径附近，属于小车/路径绘制时序造成的亚像素抗锯齿变化，肉眼不可辨；卡片材质、位置、阴影样式未变。
- 小车位置截图：`artifacts/brand-perf/traveler-{before,after}/scroll-*.png`。

## 7. 轮播视频

视频播放（CDN 可达、`videoPlaying: true`）与暂停对比：60.4 vs 60.3 FPS，Task 21.6 vs 18.5ms / 3s，无长帧。关闭轮播图片/弹幕动画：60.1–60.4 FPS，无可测差异。视频解码未落在主线程瓶颈上（headless 环境可能与真机不同）。

## 8. 建议的后续优化（本轮未实施）

1. **样式写入去重**：`draw()` 每帧写 3 条路径的 `opacity="1"` 与小车 `opacity`，值未变化也会产生 MutationRecord；先比较再写可把 834 次/2.5s 降到约 300 次。
2. **小车改用 transform 定位**：当前 `left/top` + `will-change: left, top` 会触发布局；改为 `translate3d()` 可完全走合成（需同步调整 3881 行的 `translate(-50%, calc(-50% - 12px))` 组合，必须做位置回归）。
3. **离屏/隐藏页暂停**：`document.visibilityState !== "visible"` 时跳过 draw；走出 journey 范围且进度已到 1 时可只绘制一次。
4. **图片解码**：移动端 15 张 / 559KB 图片，建议确认 `sizes` 与卡片实际宽度匹配（当前 `(max-width:760px) 78vw, 310px`），必要时加 `decoding="async"`；本轮未改图片。
5. **不要为了性能移除阴影/纹理**：B 组结果显示去掉阴影并未降低主线程开销，反而出现更差的双峰分布。

## 9. 未验证范围

- 无真实 GPU、无真机 iOS/Android、无 Safari/Firefox；headless 软件合成不代表真机光栅化与内存带宽。
- 未测公网 CDN、弱网、低端机（4× 是模拟节流）；未做 GPU 内存与层树内容分析（只能拿到层数量级 5–57）。
- 未测登录态、社区/商城/地图等其他页面的滚动性能。
- 标准生产构建仍被 54 个音频文件缺失阻塞；诊断构建不能作为发布依据。

## 10. 复现

```sh
# 1) 诊断构建（跳过内容门禁，仅性能诊断；不是发布构建）
ALLOW_MISSING_AUDIO_FILES=true NEXT_PUBLIC_SITE_URL=https://niu123.net BETTER_AUTH_URL=https://niu123.net npx next build --webpack
ALLOW_MISSING_AUDIO_FILES=true npx next start -p 3210 -H 127.0.0.1

# 2) 性能矩阵
PERF_ENVS=desktop,mobile PERF_REPS=3 PERF_SCROLL_MS=2500 PERF_WARMUP=4000 \
  PERF_GROUPS=baseline,a,b,c,d,all node scripts/perf-home-timeline.mjs

# 3) 材质隔离（滚动路径动画恒定关闭）
PERF_ENVS=desktop,mobile PERF_REPS=3 PERF_HOLD_DRAW=1 PERF_GROUPS=baseline,a,b,c \
  node scripts/perf-home-timeline.mjs

# 4) 材质与时间轴视觉回归
HOME_REVIEW_URL=http://127.0.0.1:3210 PHASE=after node scripts/check-home-timeline-ui.mjs
```

原始记录：`artifacts/brand-perf/measurements.json`、`summary*.json`、`logs/`、`traveler-*.json`、`hero.json`。

## 11. 文件

修改：

- `components/timeline-journey-traveler.tsx`：路径几何采样缓存与插值（行为、视觉不变）。

新增：

- `scripts/perf-home-timeline.mjs`：滚动性能矩阵（帧时间、Task/Script/Style/Layout、层数、几何调用、隔离组）。
- `scripts/perf-home-traces.mjs`：Tracing 版 Paint/Style/Layout 采样（headless 下只覆盖主线程绘制）。
- `docs/BRAND_V1_PERF_AUDIT_V1.md`：本文。

未修改：时间轴 CSS、轮播、Header、照片、数据与 API。
