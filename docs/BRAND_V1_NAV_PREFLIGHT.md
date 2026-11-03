# Brand V1 导航修复与上线前验收

日期：2026-11-03。入口：<http://127.0.0.1:3000/design-lab/brand-v1#day-experience>。

**本轮仅修复实验导航。正式首页尚未迁移；完整生产构建仍被既有音频缺失阻塞，不能标记为可上线。** 未提交 Git commit、未部署、未修改业务 API 或数据库。

## 1. 橙黄色外圈的来源与修复

原 `.nav button[aria-current="page"]` 明确声明 `outline: 2px solid var(--niu-honey-deep)`，颜色为 `rgb(244, 173, 67)`，使当前页即使没有键盘焦点也持续显示金色外圈。这是 Lab 的常驻 selected 样式，不是浏览器默认 focus、伪元素边框或 Box Shadow 产生的外圈。

检查了鼠标点击后/键盘聚焦后的 computed `outline`、`box-shadow`、实体边框、伪元素边框与 `:focus-visible`。修复后：

- 当前页仍为 Forest 实体按钮；原有内高光、细色边和浅底部厚度保留。
- 删除当前页常驻金色 outline，未删除 `.nav button:focus-visible`。普通鼠标点击后 outline 为 `none`；键盘聚焦为单层 Forest 3px outline、4px offset。
- Active、Active+Hover、Active+Focus-visible、Active+Focus-visible+Hover 均有独立截图和断言；焦点圈不会被选中态掩盖，也不再叠加金色圈。
- 伪元素不承担额外选中描边，没有新增黑色粗边或发光。

## 2. 尺寸与头像

原来的六等分 Grid 改为内容定宽 Flex，允许自然换行而不挤压文字。导航使用局部变量统一控制，不改全局材质 tokens：

| 参数 | 修复后 |
| --- | --- |
| 高度 | 44px |
| 水平 padding | 桌面/平板 16px；移动 14px，同类按钮统一 |
| 横向 gap | 8px |
| 底部厚度 | 中等强度约 2px，继续响应全页强度设置 |
| Hover / Pressed | -1px / +1px，导航局部减弱位移 |
| 减少动画 | 手动和系统模式均归零位移、关闭面板动画 |
| 住客入口 | 44×44px 独立圆形入口、官方牛崽图标、无普通导航厚底；原 aria-label 与点击逻辑保留 |

1440px 下，首页由约 175.50px 缩至 60.53px；1024/768px 也为约 60.53px；390/320px 为约 56.53px。原桌面按钮为 48px 高，本轮统一为 44px。头像不再是第六个等宽按钮，图标按钮仍有明确的可访问名称。

此次只改变导航参数；签到暖金按钮、品牌卡片尺寸/布局/原图、字体文件、Cream/Sage/Honey/Forest 色值保持既有实现。

## 3. 菜单与移动端

正式站点已有分类按钮展开底部面板的移动机制，断点为 760px；本轮在隔离的 `DayDropdown` 中采用同一交互形式，未安装组件库，也未改正式 `SiteNavigation`：

- 768px 保持桌面弹层；390/320px 使用固定底部面板、遮罩、关闭按钮、菜单内部滚动和 body 滚动锁。
- 仍是首页/互动/弹幕/工具/更多/用户入口，没有新增汉堡入口或改菜单分类。
- 菜单项使用整行点击区域；Nav 的内容定宽规则不会错误地作用到菜单项。
- 桌面下方空间不足且上方可用时向上展开，避免触发按钮位于视口底边时菜单被裁切；大小变化时重算。
- 方向键/Home/End、Enter、Escape、Tab、外部点击、移动遮罩/关闭按钮和焦点归还保留。移动关闭后恢复原 body overflow。
- 新的局部 1px 位移最初覆盖了父级 reduced-motion 值，已改为可归零的 Nav 变量，并补手动/系统断言。

## 4. 修复前后与状态截图

| 预览 | 修复前 | 修复后 |
| --- | --- | --- |
| 1440px 当前页 | [查看](../artifacts/brand-nav/1440-before-active.png) | [查看](../artifacts/brand-nav/1440-after-active.png) |
| 1024px 当前页 | [查看](../artifacts/brand-nav/1024-before-active.png) | [查看](../artifacts/brand-nav/1024-after-active.png) |
| 768px 当前页 | [查看](../artifacts/brand-nav/768-before-active.png) | [查看](../artifacts/brand-nav/768-after-active.png) |
| 390px 手机 | [查看](../artifacts/brand-nav/390-before-active.png) | [查看](../artifacts/brand-nav/390-after-active.png) |
| 320px 窄屏 | [查看](../artifacts/brand-nav/320-before-active.png) | [查看](../artifacts/brand-nav/320-after-active.png) |

组合与交互：

- [Active + Focus-visible](../artifacts/brand-nav/1440-after-active-focus.png)
- [Active + Hover](../artifacts/brand-nav/1440-after-active-hover.png)
- [Active + Focus-visible + Hover](../artifacts/brand-nav/1440-after-active-focus-hover.png)
- [Pressed](../artifacts/brand-nav/1440-after-pressed.png)、[Default + Hover](../artifacts/brand-nav/1440-after-default-hover.png)
- [桌面 Dropdown](../artifacts/brand-nav/1440-after-dropdown.png)、[手机底部菜单](../artifacts/brand-nav/390-after-dropdown.png)

菜单/Modal/Toast/Tabs 的完整流程另见本轮刷新后的 `artifacts/design-lab-day/`；原有组件截图在 `artifacts/brand-v1/`，字体对照在 `artifacts/typography/`。截图都来自本地 Chromium，不是绘制的效果图。

## 5. 交互状态验收范围

| 状态 | 检查内容 |
| --- | --- |
| Default | Cream、内容宽度、统一 padding/高度；非选中项无常驻外圈 |
| Active | Forest；鼠标点击后无金色 outline |
| Hover | 精细指针上浮 1px，原有柔和材质保留 |
| Pressed | 下压 1px；没有强倾斜或粗边 |
| Focus-visible | 键盘 3px Forest 单层外圈；与当前页/悬浮同时存在 |
| Disabled | 导航无禁用入口，标为不适用，不虚构业务入口；签到提示/表单等禁用态走原样板间流程回归 |
| Dropdown Open | 显式 ARIA、选中项、方向键与焦点、完整视口边界、遮罩/关闭和滚动锁 |

1440/1024/768px 检查鼠标 Hover/Pressed；390/320px 检查模拟触摸激活、菜单操作和键盘辅助操作。导航文字 `white-space: nowrap`，控件不压缩，容器允许换行；断言无页面横向溢出。

## 6. 构建、Lint 与回归

检查命令：

```sh
npm run lint
npm run typecheck
npm test -- tests/companion-toast-queue.test.ts tests/companion-theme.test.ts
node scripts/check-brand-nav-ui.mjs
node scripts/check-design-lab-day-ui.mjs
node scripts/check-design-lab-typography-ui.mjs
node scripts/check-brand-showroom-ui.mjs
env NEXT_PUBLIC_SITE_URL=https://niu123.net BETTER_AUTH_URL=https://niu123.net npm run build
env NEXT_PUBLIC_SITE_URL=https://niu123.net BETTER_AUTH_URL=https://niu123.net npx next build --webpack
git diff --check
```

标准构建和独立编译必须分开解读：

- `npm run build`：**失败**，首先被 `verify:content` 的 54 个既有音乐文件缺失拦截，尚未进入编译。
- 单独 `next build --webpack`：webpack 可编译前端，但仍因 `lib/music.ts` 对本地音乐文件的检查，在页面数据收集阶段失败。因此**完整生产构建未通过**，没有可据此宣称通过的完整生产产物。
- 没有设置忽略音频的构建标志，没有更改媒体清单、补造文件或削弱发布门禁；开发预览已有的环境设置不等于正式构建成功。
- 全量 lint：0 errors、1 个既有 warning，位于 `deploy/community/bot-ingress-runtime.cjs:48` 的未使用 `error`；未为 UI 任务改动社区代码。
- 相关 Vitest：2 文件 / 10 项通过。类型检查单独执行，不把 Next 配置中的跳过内建类型校验当成 TypeScript 通过。

本轮最终浏览器结果：导航五种宽度全部通过，真实流程四屏、字体专项三屏、原组件样板间四屏均通过；实验 API 请求、运行时异常与 Hydration 错误均为 0。首页 Header、账号面板和地图选定区域的样式一致，截图差异像素比例均为 0。

最终版本独立编译日志：[compile.log](../artifacts/brand-nav/compile.log)，显示 webpack 编译成功（7.4s），随后在页面数据收集失败；[内容门禁日志](../artifacts/brand-nav/content-gate.log) 和 [构建状态摘要](../artifacts/brand-nav/build-status.json) 分开记录失败阶段，没有使用音频忽略开关。

浏览器证据文件：[导航修复前](../artifacts/brand-nav/before-results.json)、[导航修复后](../artifacts/brand-nav/after-results.json)、[真实流程](../artifacts/design-lab-day/results.json)、[字体专项](../artifacts/typography/results.json)、[组件与隔离](../artifacts/brand-v1/results.json)。

浏览器记录运行时和 Hydration 错误、实验 API 请求并要求为空。字体专项包含实际字形来源、首次回退、失败与重试；真实流程包含 Modal 焦点与关闭、Toast、Tabs、表单、减少动画和 axe。正式页面隔离检查以首页 Header、账号面板和地图区域为范围；不冒充全站所有页面与登录态的视觉回归。

## 7. 本轮文件

修改：

- `components/design-lab/brand-v1/day-experience.module.css`：Nav 尺寸、焦点、头像与菜单材质/响应式。
- `components/design-lab/brand-v1/day-dropdown.tsx`：移动底部面板、关闭/遮罩、滚动锁与桌面方向避让。
- `components/design-lab/brand-v1/day-experience.tsx`：为既有住客图标入口添加 title，登录/导航状态逻辑不变。
- `scripts/check-design-lab-day-ui.mjs`：按新的导航 1px 动效验收，移动菜单截图与遮罩操作适配。

文档追加：`docs/DESIGN_LAB_FINAL_ACCEPTANCE_V1.md` 链接最新导航修复与构建状态。

新增：`scripts/check-brand-nav-ui.mjs`、本报告、[正式首页迁移清单](BRAND_V1_HOME_MIGRATION_CHECKLIST.md)。原有未提交内容保留，未新增依赖。

## 8. 未解决事项与建议

1. **构建阻塞**：本地 54 个音频缺失。需在具有完整媒体资源的工作区重跑标准构建；本任务不进行音频维护、上传或部署。
2. **字体预算**：实验 Island 仍约 3.36 MiB；进入正式首页前应完成生产加载与分片方案。
3. **验证边界**：尚未完成真机 iOS/Android、Safari/Firefox、真实输入法和读屏器验证。axe 对渐变对比度/动态引用的人工复核边界沿用最终交互报告，不宣称完整 WCAG 认证。
4. **尚未迁移**：实际 Header 中的 Logo/人数/签到组合、真实账号入口和轮播媒体链路未应用 Brand V1；不能将 Lab 的紧凑导航截图视为正式首页成品。

建议人工确认后按迁移清单进入首页有限范围改造；**目前不建议上线或宣布生产验收完成**。首批只考虑顶部导航、签到外观、人数统计胶囊和轮播外围容器，商城/社区/地图/后台不纳入。下一步须先明确字体预算，并解除完整构建阻塞。
