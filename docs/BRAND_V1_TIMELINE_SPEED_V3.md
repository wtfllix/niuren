# 首页时间轴小车流畅度修复 V3（诊断 + transform 隔离实验）

日期：2026-11-03。前置：[性能审计 V1](BRAND_V1_PERF_AUDIT_V1.md)、[滚动动画优化 V2](BRAND_V1_TIMELINE_PERF_V2.md)。

未提交 Git commit、未部署；未修改时间轴材质、拍立得、纹理、图钉、照片、轮播、Header、音乐播放器或 API。

## 1. 结论先行

1. **没有复现浏览器层面的掉帧**：用户 trace 与本地复测都显示主线程空闲（滚动期 14%）、长任务 0、Layout 1.2ms、Paint 36ms/1.8s；>33ms 的帧间隔全部落在滚轮两次拨动之间的停顿里。
2. **没有位置跳跃**：路径采样插值最大误差 0.86px（7397px 路径），10 个固定滚动位置与 V1 参考最大偏差 0.1px。
3. **RAF 同步正确**：scroll 事件与 rAF 1:1（205/205），每帧最多一次 `draw()`；隐藏页面与稳定终点均 0 次写入。
4. **不推荐采用包装层 + translate3d 方案**：A（当前 `translate` 属性）与 D（静态偏移包装层 + 内层 translate3d）在 5 次重复下 task 差 −3%、style 差 −12%/−50%，Mutation 次数与层数完全相同，帧时间无差异——属于噪声级别，且当前实现已经有独立合成层。按"没有稳定改善就保留现实现"的原则，**保留更简单的当前实现**。
5. 剩余体感更可能来自**运动映射**（S 形路径上竖直速度随段变化）与滚轮/触摸的滚动节奏，不是材质或布局。

## 2. 卡顿类型判定

| 类型 | 判定 | 证据 |
| --- | --- | --- |
| 浏览器实际掉帧 | 未复现 | 用户 trace：主线程 RunTask 256ms/1.79s=14%，单任务 ≤2.5ms，长任务 0；本地默认与 GPU 路径均为 p95 16.7ms（GPU 路径见 §3 注） |
| 位置更新跳跃 | 不存在 | 插值误差 ≤0.86px；10 个滚动位置偏差 ≤0.1px |
| Scroll / RAF 不同步 | 不存在 | 205 个 scroll 事件对应 205 次 `FireAnimationFrame`，每帧最多一次 draw |
| Layout / Paint / Composite 过高 | 否 | Layout 1.2ms、UpdateLayoutTree 25ms、Paint 36ms、Raster 33ms（1.8s 滚动窗口） |
| 材质在滚动时额外重绘 | 否 | 关闭背景/卡片材质的隔离组没有稳定下降；卡片材质关闭组反而更高（见 §4） |
| 强制同步布局 | 低 | 用户 trace 中带 stack 的 Layout/Style 共 1021 次、合计 30ms；当前实现已移除每帧写后读 |

用户 trace 补充：5 次 >100ms 的滚动事件间隔（123–148ms）全部对应滚轮两簇之间的手部停顿（wheel 事件成簇出现），不是滚动中掉帧。

## 3. 测试环境说明

- 构建：诊断生产构建（`ALLOW_MISSING_AUDIO_FILES=true next build --webpack` + `next start`），**不是发布构建**。
- 默认：headless Chromium，软件合成（SwiftShader）。这是本机可稳定复现 60fps 的环境，用于 A/B/C/D 对比。
- 尝试 GPU 合成：`--enable-gpu --ignore-gpu-blocklist --use-gl=angle --use-angle=gl` 后 `gpu_compositing` / `rasterization` 变为 enabled，但后端是 **ANGLE + llvmpipe（软件 OpenGL）**，不是真实显卡；该环境下桌面 1440×900 出现 p95 350ms 的软件光栅停顿，**连关闭小车动画的对照组也一样**，因此只能证明这是 llvmpipe 的光栅瓶颈，不能用于归因，也不代表真机。移动 390×844 在该环境仍保持 60fps。
- 因此本报告的性能归因基于默认软件合成环境下的**相对差异**；绝对帧率不代表线上。

## 4. A/B/C/D 隔离结果

滚动协议：时间轴上方 120px 起，2.5s 内滚到文档底部；预热 4s；桌面 1440×900 DPR1、移动 390×844 DPR3 + CPU 4×；每组 5 次取中位（A/D）、3 次（C）。

| 组 | 桌面 Task / Script / Style / Layout | 移动 Task / Script / Style |
| --- | --- | --- |
| A 当前实现（translate 属性） | 272 / 19.2 / 17.7 / 1.2 ms | 274.6 / 55.4 / 16.6 |
| B 关闭时间轴材质，保留小车 | 无稳定下降（材质隔离见 V2 §4：卡片材质关闭组反而 178/173/86/182/83 vs 基线 91/81/87/82/85） | 无稳定下降 |
| C 保留材质，关闭小车动画 | **85.3 / 27.0 / 1.9 / 0.8 ms** | **286.4 / 101.8 / 4.6** |
| D 包装层 + translate3d | 263.4 / 18.9 / 15.6 / 1.2 ms | 266.8 / 53.5 / 8.2 |

- A→C（关掉小车）在桌面把 Task 从 292 降到 85ms、Style 从 17.6 降到 1.9ms，说明**小车这段逻辑仍是唯一有量级的滚动开销**（但绝对值很小、且不掉帧）。
- A vs D：Mutation 次数（332 / 618）与层数（56 / 5）完全相同，帧时间一致；Task 差约 3%，在 5 次重复的波动范围内。
- 材质组（B）没有稳定收益，与 V1 审计一致：**不是材质导致**。

## 5. transform 隔离实验（已实施后回退）

实验实现：

- DOM：`<span class="timeline-traveler"><span class="timeline-traveler-motion"><Image/></span></span>`；
- 外层保留静态居中/`-12px` 纵向偏移的 `transform`，内层只写 `translate3d(x, y, 0)`，两者互不覆盖；
- 通过 `?traveld=1` 在同一构建内切换 A/D，保证条件完全一致；
- 位置、遮挡、可见性、去重逻辑全部复用。

结果见 §4：没有稳定改善（层数、写入次数一致，Task 差异在噪声内）。**按任务约束"如果 transform 没有稳定改善性能，则保留当前实现"，实验代码已完全回退**，保留当前更简单的 `translate` 属性实现——它本身已经走 transform 矩阵并有独立合成层（LayerTree 实测 96×96 独立层）。

## 6. 视觉与行为回归（最终实现）

| 检查 | 结果 |
| --- | --- |
| 10 个滚动位置（0/400/900/1400/2200/3200/4200/5200/6200/7000→6399） | 与 V1 参考最大偏差 **0.1px**，遮挡状态一致 |
| 快速反向滚动（底→顶） | dx=0、dy=0.1px |
| 滚动中隐藏页面 | 20 次滚动事件 **0 次样式写入**；恢复后位置 0px 偏差 |
| Resize 1440→390→1440 | 回到 1400 后 0px 偏差 |
| 稳定终点 30 次滚动事件 | **0 次样式写入** |
| `prefers-reduced-motion` | 位置 0px 偏差，小车可见 |
| 320 / 390 / 768 | 无错误（小屏按既有规则隐藏小车） |
| 时间轴几何（`check-home-timeline-ui.mjs`） | 通过（舞台/节点/卡片/图钉/年份/路径 `d` 未变） |
| 整页截图 | 与上一版差异仅小车自身亚像素重采样，肉眼无差别 |

## 7. 修改文件

- `components/timeline-journey-traveler.tsx`：V1 几何采样缓存 + V2 写入去重/可见性/离屏跳过 + `translate` 定位 + 布局测量缓存（无每帧写后读）。
- `components/timeline-explorer.tsx`：卡片揭示从 React state 改为直接加 `is-visible` class，去掉每张卡片进入视口时对 16 个节点的 re-render（视觉不变）。
- `app/globals.css`：仅 `.timeline-traveler` 的 `left/top: 0` 与 `will-change: transform`。
- 本文档。

未修改：时间轴材质/阴影/纹理/图钉、照片与数据、轮播、Header、音乐播放器、API。

## 8. 测试与构建

- `tsc --noEmit` 通过；`eslint` 0 error；`git diff --check` 干净。
- `check-timeline-traveler-behavior.mjs`、`check-home-timeline-ui.mjs`（对最终构建）通过。
- 标准 `npm run build` **仍失败**于 `verify:content` 的 54 个既有音乐文件缺失；诊断构建不能作为发布结论。

## 9. 明确结论与后续

**不推荐改用包装层 + translate3d**：没有稳定性能收益，当前 `translate` 实现已合成、无布局，保留更简单的方案。

如果实际使用中仍能感知"节点处一顿"，剩余可疑点按优先级是：

1. **运动映射**：路径是 S 形，节点处切线竖直、段中斜向，按路径长度匀速会让竖直速度在节点处偏高、段中偏低；可改成"按屏幕 Y 恒定速度"映射（不动路线，只改 progress→距离的函数），需要视觉确认。
2. **滚动输入节奏**：滚轮一格一格 vs 触控板平滑；可让用户用触控板验证是否仍然出现。
3. **设备/扩展**：用户 trace 中扩展 `freeze-controller.js` 在滚动期占 49ms，建议无痕 + 禁用扩展复测。

复现：

```sh
ALLOW_MISSING_AUDIO_FILES=true NEXT_PUBLIC_SITE_URL=https://niu123.net BETTER_AUTH_URL=https://niu123.net npx next build --webpack
ALLOW_MISSING_AUDIO_FILES=true npx next start -p 3210 -H 127.0.0.1
PERF_ENVS=desktop,mobile PERF_REPS=5 PERF_GROUPS=baseline,wrap node scripts/perf-home-timeline.mjs
node scripts/check-timeline-traveler-behavior.mjs
HOME_REVIEW_URL=http://127.0.0.1:3210 PHASE=after node scripts/check-home-timeline-ui.mjs
```
