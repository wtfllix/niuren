# 首页时间轴滚动动画优化 V2（写入去重 / 可见性 / 离屏稳定态）

日期：2026-11-03。基于 [性能审计 V1](BRAND_V1_PERF_AUDIT_V1.md) 的实测结果，本轮只做低风险优化，**不改动 Brand V1 的任何视觉**。

未提交 Git commit、未部署；未修改材质、照片、轮播、API 或依赖。

## 1. 变更内容

`components/timeline-journey-traveler.tsx`：

1. **保留 V1 的几何采样缓存**：`samplePathGeometry()` 240 点采样 + 弧长线性插值；缓存仍随 resize/断点失效重建。没有恢复每帧 `getTotalLength()` / `getPointAtLength()`。
2. **样式写入去重**：
   - 3 条路径的 `stroke-dashoffset` 与 `opacity` 逐条缓存上次写入值，相同则跳过（dashoffset 以 5 位小数比较）；
   - 小车 `left` / `top` 用 0.2px 阈值比较，`opacity` 只在首次写入；
   - 连接线 `viewBox` / `d` 合并成签名比较，稳定时不再 `setAttribute`。
3. **隐藏暂停与恢复**：`visibilityState !== "visible"` 时取消待执行的帧、`draw()` 直接返回；恢复可见时清空写入缓存并立刻按当前滚动位置重绘一次，保证不沿用旧值。
4. **离屏稳定态跳过**：时间轴完全滚出视口且进度已在 0（顶部之上）或 1（底部之下）时，不再重复计算；反向滚动使 rect 回到视口后立即恢复。
5. resize、断点变化、`prefers-reduced-motion` 切换都会清空几何与写入缓存后再重绘。

## 2. 性能对比（同环境、同协议）

环境与 V1 审计一致：诊断生产构建（`ALLOW_MISSING_AUDIO_FILES=true next build --webpack` + `next start`，**不是发布构建**）、headless Chromium、移动 390×844 / DPR3 / CPU 4×、桌面 1440×900 / 1×；预热 4s，2.5s 内从时间轴顶部滚到文档底部，每组 3 次取中位。

> 本轮把滚动脚本从 `scrollTo(0,y)` 改为 `scrollTo({ top:y, behavior:"instant" })`。页面全局设置了 `scroll-behavior: smooth`，旧写法会让滚动被平滑插值、路径不可复现；因此 V1 与 V2 都在修正后的 instant 协议下重新测量，保证可比。

| 指标 | V1 移动 | V2 移动 | V1 桌面 | V2 桌面 |
| --- | ---: | ---: | ---: | ---: |
| Script | 125.5ms | 130.1ms | 37.9ms | 36.8ms |
| Task | 347.5ms | 352.2ms | 287.9ms | 290.9ms |
| Style | 19.2ms | 18.8ms | 17.6ms | 16.6ms |
| Layout | 2.0ms | 1.3ms | 7.1ms | 5.2ms |
| DOM 样式写入 | 771 | 769 | 771 | **480（−38%）** |
| SVG 几何调用 | 3 | 3 | 3 | 3 |
| p95 帧时间 | 16.7ms | 16.7ms | 16.7ms | 16.7ms |
| 长帧（>50ms） | 0 | 0 | 0 | 0 |

**结论（如实记录）**：连续滚动时两条路径的 `stroke-dashoffset` 与小车的 `left/top` 本来每帧都在变化，去重能省下的写入有限——移动端基本持平（771→769），桌面端因滚动事件合并更多而减少 38%（771→480）。Script/Task 的差异在重复实验噪声内（±5%）。**V2 的主要收益在"停止滚动后的稳定态"和"页面隐藏时"，不在连续滚动过程中。**

按代码路径，V1 每次绘制固定写 3 路径 × 2 + 小车 3 = 9 次；V2 在稳定终点实测为 **0 次**（见 §3）。

## 3. 行为验证（`scripts/check-timeline-traveler-behavior.mjs`）

| 场景 | 结果 |
| --- | --- |
| 10 个滚动位置（0/400/900/1400/2200/3200/4200/5200/6200/7000→6399） | 小车位置与 V1 参考最大偏差 **0.2px**，遮挡状态全部一致 |
| 快速反向滚动（底部 → 顶部） | 位置与参考完全一致（dx=0，dy=0） |
| 滚动中隐藏页面 | 隐藏期间 20 次滚动事件产生 **0 次样式写入**；隐藏时把滚动目标改到 5200，恢复可见后位置与参考一致（dx=0，dy=0） |
| Resize（1440 → 390 → 1440） | 断点切换后几何/写入缓存重建，回到 1400 后位置与参考一致（dx=0，dy=0），小车仍可见 |
| 稳定终点 30 次滚动事件 | **0 次样式写入**（V1 约 9 次/绘制） |
| `prefers-reduced-motion` | 位置与参考一致（dx=0，dy=0），小车可见 |
| 320 / 390 / 768 | 无 JS 错误；小屏按既有规则隐藏小车（`display:none`），布局与时间轴几何检查通过 |

## 4. 视觉回归

- 时间轴几何：`HOME_REVIEW_URL=http://127.0.0.1:3210 PHASE=after node scripts/check-home-timeline-ui.mjs` 通过（舞台、16 节点、卡片、图钉、年份、路径 `d` 全部未变）。
- 小车在 5 个滚动位置的整屏截图与 V1 对比：差异像素 0–102（0.000%–0.008%），肉眼不可辨。
- 材质、阴影、纹理 CSS 本轮零改动。

## 5. 修改文件

- `components/timeline-journey-traveler.tsx`：写入去重、隐藏暂停/恢复、离屏稳定态跳过、缓存失效后的状态重置。
- `scripts/check-timeline-traveler-behavior.mjs`（新增）：位置/反向滚动/可见性/resize/减少动画/宽度/稳定终点的行为回归。
- `scripts/perf-home-timeline.mjs`、`scripts/perf-home-traces.mjs`：滚动改为 `behavior:"instant"`，保证路径可复现。
- `docs/BRAND_V1_TIMELINE_PERF_V2.md`：本文。

未修改：时间轴 CSS、轮播、Header、照片、`left/top` 定位方式、SVG 路径形状、图片尺寸、API/数据库。

## 6. 测试与构建

- `npx tsc --noEmit`：通过；`npx eslint`（组件与脚本）：0 error。
- `check-timeline-traveler-behavior.mjs`：通过（上表）。
- `check-home-timeline-ui.mjs`（对 V2 构建）：通过。
- 标准 `npm run build`：**仍失败**于 `verify:content` 的 54 个既有音乐文件缺失；诊断构建成功只用于性能测量，**不是发布成功**。

## 7. 未解决与风险

1. 连续滚动时样式写入几乎没减少（值每帧确实在变），V2 的收益集中在静止/隐藏状态；如果后续要继续压缩滚动期开销，需要把 `left/top` 改为 `translate3d`（本轮按要求不做）并去重路径写入的数学精度。
2. Headless Chromium（软件合成）不能代表真机 GPU 与低端机；本轮所有数字都是模拟环境结果。
3. 隐藏测试用 `Object.defineProperty(document, "visibilityState") + visibilitychange` 模拟（headless 多标签页不会真正把页面置为 hidden），验证的是我们的事件处理路径，不是浏览器真实的后台节流行为。
4. 320/390/768 下小车本身被既有 CSS 隐藏，行为检查只能确认无错误与布局不漂移。
5. 诊断构建跳过了内容门禁，不能作为上线依据。

## 8. 复现

```sh
# 诊断构建（仅性能测量；不是发布）
ALLOW_MISSING_AUDIO_FILES=true NEXT_PUBLIC_SITE_URL=https://niu123.net BETTER_AUTH_URL=https://niu123.net npx next build --webpack
ALLOW_MISSING_AUDIO_FILES=true npx next start -p 3210 -H 127.0.0.1

PERF_ENVS=mobile,desktop PERF_REPS=3 PERF_SCROLL_MS=2500 PERF_WARMUP=4000 \
  PERF_GROUPS=baseline,d node scripts/perf-home-timeline.mjs

node scripts/check-timeline-traveler-behavior.mjs
HOME_REVIEW_URL=http://127.0.0.1:3210 PHASE=after node scripts/check-home-timeline-ui.mjs
```

记录：`artifacts/brand-perf/summary-v1-instant.json`、`summary-v2-instant.json`、`v2-behavior/results.json`、`traveler-after/`（V1 参考截图）。

---

## 附：V3 —— 小车改用合成层定位（2026-11-03 追加）

根据用户提供的 DevTools trace（8.16s，实际滚动 5.50–7.26s）：主线程 RunTask 仅 256ms（14%），页面 JS 13ms，Paint 36ms、Layout 12ms、Raster 33ms，长任务 0；GPU 进程 989 个小任务共 340ms；扩展 `freeze-controller.js` 反而占了 49ms。说明剩余体感卡顿不在主线程计算，而在"位置更新走布局 + 每帧写后读 DOM"这条链路上。

### 改动

- `.timeline-traveler`（`app/globals.css`）：`left: 0; top: 0;`，`will-change: left, top` → `will-change: transform`；原有 `translate(-50%, -50%)` 与 `translate(-50%, calc(-50% - 12px))` 保持不变。
- `components/timeline-journey-traveler.tsx`：
  - 小车位置从 `style.left/top` 改为 `style.translate = "xpx ypx"`（与 CSS transform 组合成一次合成层位移，不再触发布局）；
  - 移除每帧的 `traveler.getBoundingClientRect()` / `machineButton.getBoundingClientRect()`；改为挂载、resize、字体就绪时各测一次，遮挡判断用缓存的尺寸/偏移与按钮文档坐标推算；
  - 保留 V1 几何采样缓存与 V2 的写入去重、可见性暂停、离屏稳定态跳过；去重阈值仍为 0.2px。

### 性能对比（同环境、instant 滚动、3 次中位）

| 指标 | V2 移动 | V3 移动 | V2 桌面 | V3 桌面 |
| --- | ---: | ---: | ---: | ---: |
| Script | 130.1ms | 128.2ms | 36.8ms | 37.8ms |
| Task | 352.2ms | 364.3ms | 290.9ms | 292.2ms |
| Style | 18.8ms | 18.5ms | 16.6ms | 17.6ms |
| Layout | 1.3ms | 1.1ms | 5.2ms | **1.2ms（−77%）** |
| DOM 样式写入 | 769 | **618（−20%）** | 480 | **332（−31%）** |
| p95 / 长帧 | 16.7ms / 0 | 16.7ms / 0 | 16.7ms / 0 | 16.7ms / 0 |

Script/Task 的差异仍在噪声内；**布局时间与写入次数是明确下降的**，小车位移现在只参与合成。

### 行为回归（`check-timeline-traveler-behavior.mjs`）

10 个滚动位置与 V1 参考最大偏差 **0.1px**；反向滚动 0/0.1px；隐藏期间 0 次写入、恢复后 0px 偏差；resize 后 0px 偏差；稳定终点 0 次写入；减少动画 0px 偏差；无 JS 错误。时间轴几何检查（`check-home-timeline-ui.mjs`）通过。

### 视觉回归

整页截图与 V1 差异 0.20%–0.28%，差异集中在**小车自身像素**（合成层亚像素重采样），其余区域约 100px 噪声；2× 放大对比裁剪图肉眼无差别，位置/尺寸/遮挡均未变。

### 仍需确认

该环境为 headless 软件合成，无法代表真机 GPU。建议在**无痕窗口、禁用扩展**的情况下重录一次：若卡顿消失，说明此前主要受扩展影响；若仍有，下一步把路径描线更新降到 30Hz 或只更新可视段。
