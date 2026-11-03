# 三千牛棚 · 时间轴事件弹窗材质补齐 V1

日期：2026-11-03。范围：首页时间轴节点与 `/stats` 行程评分榜共用的 `TimelineEventModal`。

前置：[首页时间轴材质升级 V1](BRAND_V1_HOME_TIMELINE_V1.md)、[主站共享主题 V1](BRAND_V1_MULTIPAGE_V1.md)。

## 1. 问题

点击首页时间轴节点后，事件弹窗仍然使用旧的手账材质：墨色硬边、`12px 14px 0` 暖金硬影、金色照片边和墨线标签；与已经升级过的首页纸面材质明显脱节。

原因不是选择器写错，而是**作用域缺失**：`TimelineEventModal` 通过 `createPortal` 渲染到 `document.body`，天然落在 `SiteShell` 的 `[data-niu-brand="v1"]` / `[data-niu-home]` 之外。`app/home-brand.css` 的时间轴材质只在首页作用域内生效，共享的 `app/brand-v1.css` 也依赖 `[data-niu-brand]`，因此弹窗一个都命中不了。

## 2. 改动

| 文件 | 改动 |
| --- | --- |
| `components/timeline-event-modal.tsx` | portal 根节点（`.person-modal-backdrop`）补 `data-niu-brand="v1"`，让共享 tokens 与材质在遮罩层内继续生效。不改尺寸、栅格、滚动、聚焦与关闭逻辑。 |
| `app/brand-v1.css` | 新增「阶段 F 时间轴事件弹窗」：遮罩、弹窗纸面、左右分栏、现场照片、关闭按钮、影像列表、标签/来源/留言、B 站按钮与移动端收敛。 |

## 3. 材质口径

与 [首页时间轴材质升级 V1](BRAND_V1_HOME_TIMELINE_V1.md) 同一套语言：

- 弹窗本体：奶油纸面渐变 + 极低对比纸纹 + 1px `rgba(203,187,158,.9)` 描边 + 顶部内高光 + 3px 纸板厚度 + 柔和外影；去掉暖金硬影与大圆角冲突。
- 现场照片：`7px` 照片纸白边 + 1px 暖边 + 2px 纸板 + 接触/环境阴影，与拍立得一致；保持原有 `-0.7deg` 倾角与 `fill` 裁切。
- 左右分栏：左栏纸面留白稍亮，右栏更亮；分隔线从墨色实线改为印刷虚线；移动端单列时虚线落在底部，避免右缘多出竖线。
- 影像卡片：奶油纸卡 + 1px 描边 + 薄纸板 + 软影；封面保留原有识别色。
- 关闭按钮：奶油圆钮 + 1px 描边 + 2px 厚度，hover 仅上浮 1px。
- 标签、资料来源、留言列表/输入框/分页：统一到纸面底与暖描边；选中的排序按钮保留森林绿实底，避免奶油底 + 白字不可读。
- 「去 B 站考古」保留粉色识别，但补上品牌按钮的左上受光与 2px 厚度，不再是纯平面色块。

## 4. 零行为变化

未修改：弹窗尺寸与栅格、滚动与滚动锁定、Tab 焦点循环、Escape 关闭、ARIA、`createPortal` 目标、图片尺寸/裁剪/sizes、评分与留言请求、D1–D5 数据读取。

## 5. 验证

| 项 | 结果 |
| --- | --- |
| Playwright 定向（1440、390，Chromium） | 通过：首页节点与 `/stats` 入口都能打开同款纸面弹窗；无横向溢出；Escape 关闭正常 |
| 选中排序按钮 | 森林绿底 + 奶油白字，可读 |
| 移动端分栏 | 仅底部虚线，右缘无多余竖线 |
| `eslint components/timeline-event-modal.tsx` | 通过 |
| `npm run typecheck` | 通过 |
| 控制台 | 仅有本地数据库缺失导致的 `/api/v1/comments`、`/api/account/point-notifications` 503，与本次改动无关 |

截图（`artifacts/brand-timeline/modal/`，Git 忽略）：`modal-1440.png`（改动前）、`after3-modal-1440.png`（改动后）、`after2-390.png`（移动端）、`after2-stats-1440.png`（`/stats` 入口）。

## 6. 未验证与风险

1. 未做 Firefox / Safari / 真机验证；`backdrop-filter` 不支持时只有暖色遮罩，不影响可读性。
2. 人物档案弹窗（`PersonModal`）不在本轮范围，仍是旧材质；如需统一，后续单独处理。
3. 弹窗内容（评分、留言）在窄屏仍可滚动，未改变原高度策略。
4. 完整生产构建未执行：仓库仍有既有音频文件门禁，与本次样式改动无关。
