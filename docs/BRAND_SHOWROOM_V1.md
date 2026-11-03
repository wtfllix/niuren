# 三千牛棚品牌视觉组件样板间 V1

交付日期：2026-11-03。入口：`/design-lab/brand-v1`，本地预览为 <http://127.0.0.1:3000/design-lab/brand-v1>。独立实验路由，默认 Brand V1、中等立体强度。没有提交 commit 或部署，等待人工验收。

补充实验：[字体体系 V1](DESIGN_LAB_TYPOGRAPHY_V1.md) 在本页新增独立字体切换。默认 Current 保留下文的系统字体基线；只有选择 Island 才按需下载局部字体，下文原始字体说明不代表 Island 模式。

最新：[最终交互验收 V1](DESIGN_LAB_FINAL_ACCEPTANCE_V1.md) 新增 07 真实流程，默认 Island；下文保留前期基线说明。

## 实现与参考边界

遵循 [审计报告](ANIMAL_ISLAND_UI_AUDIT_V1.md) 的 C 策略：保留现有功能组件，参考 Animal Island UI 的主按钮深度与按压方法，建立三千牛棚自己的材质层。没有安装 Animal Island UI，没有引入其全局样式、字体、图标或吉祥物。

重新阅读官方 Skill 及相关设计规范，以审计固定源码 `02fa9da20534d303a4757563102229847e15b3c6` / 发布版本 3.0.0 为参考，不声称已验证其他版本。上游：[Skill](https://github.com/guokaigdg/animal-island-ui/blob/02fa9da20534d303a4757563102229847e15b3c6/skills/animal-island-ui-style/SKILL.md)、[设计系统](https://github.com/guokaigdg/animal-island-ui/tree/02fa9da20534d303a4757563102229847e15b3c6/docs/design-system)。

官方规则中 Card 无阴影、专属字体/图标、有机 SVG Modal 等，与本轮品牌要求不同；本轮以用户要求为准。实现是品牌衍生原语，不是官方组件 API 或严格符合上游视觉契约的主题。参考实现保留 [MIT 完整许可](third-party/animal-island-ui-LICENSE.txt)，并在相关 CSS 中署名。

当前代码与任务描述的差异：原实验页实际有 A/B/C，没有 D。本轮完整保留已有内容，没有虚构或补造 D。Current 是当前网站粗轮廓、硬阴影、胶囊按钮等基础视觉的局部投影；它与 Brand V1 共用组件、内容、状态及布局，不是正式页面的逐像素复制。

## 样板间与复用

| 模块 | 展示内容 | 实现与复用 |
| --- | --- | --- |
| 实体按钮 | Cream / Sage / Honey，主次、Ghost、禁用，默认 / Hover / Pressed | 新增 `BrandButton`，原生 button 语义；参考上游三状态厚度关系 |
| 卡片 | 居民信息、牛崽内容、纪念收藏 | 新增 `BrandSurface`，共享表面与分级深度，图片采用内嵌展示，收藏卡以暖金面色和构图强调 |
| 标签状态 | Badge、Tag、Status、Counter | 新增轻量展示层；低强调元素不加实体底边 |
| 表单 | Input、Select、Checkbox、Switch、Tabs | 保留原生输入/选择行为；新增受控 Switch 和带方向键、Home/End、ARIA 关联的 Tabs |
| 浮层提示 | Modal、Notification、Tooltip | 复用 `AccountDialog` 的原生 dialog、顶层、优先级与滚动锁；复用 `CompanionToastProvider` / 队列及其计时、去重；新增局部展示壳和 Tooltip |
| 品牌卡片 | 官方牛崽、奶油表面、鼠尾草内嵌区、暖金按钮、星星、静态曲线 | 复用官方图片与星星 SVG，Rough.js 绘制一次静态曲线；没有修改素材内容 |

弹窗只在实验封装中补齐 Tab 焦点循环、关闭后归还触发按钮；没有修改 `AccountDialog`。Portal 上通过局部 data 属性桥接主题，关闭清理，不在 body 或 `:root` 注入主题。通知使用嵌套的演示 Provider，不消费正式积分通知。交互数据只在 React state，刷新重置。

页面支持 Current / Brand V1 快速切换、低 / 中 / 高厚度、手动减少动画与系统减少动态效果。切换模式不重建表单、Tabs 或收藏状态。

## Design Tokens

集中定义在 [`tokens.css`](../components/design-lab/brand-v1/tokens.css)，由 `[data-niu-theme]` 作用域承载，使用 `--niu-*` 前缀。该文件不依赖 React，可供后续 Vue 样式引用；React 展示原语不能直接供 Vue 使用。

### Color 与字体

| Token | 来源 / 默认值 | 用途 |
| --- | --- | --- |
| `--niu-cream` | `--paper-light` / `#fffaf0` | 主表面 |
| `--niu-paper` | `--paper` / `#fff1d7` | 页面暖纸背景 |
| `--niu-sage` | 伴侣亮色已有 `#e7f0eb` | 辅助表面 |
| `--niu-forest` | 伴侣亮色已有 `#315e4b` | 深色交互、强调文字 |
| `--niu-green` | `--forest` / `#3f746c` | 森林面高光、手绘曲线 |
| `--niu-honey` / `--niu-honey-deep` | `--brass-light` / `#ffd472`、`--brass` / `#f4ad43` | 重点操作与暖金层次 |
| `--niu-ink` / `--niu-muted` | `--ink` / `#27334a`、`--ink-soft` / `#626779` | 正文与次要文字 |
| `--niu-edge-base` / `--niu-line` | `--paper-deep`、`--line` | 边缘与分隔线 |
| `--niu-white` / `--niu-grain` | `#fffef9`、低透明暖色颗粒 | 面光与纸张氛围 |
| `--niu-font` | 现有 `--font-sans-cn` 系统字体 | 不增加字体下载；标题沿用本机宋体 / 楷体回退 |
| `--niu-focus` | 深森林绿 | 清晰焦点 |

### Radius、Elevation、Material

| 类别 | Token / 值 | 规则 |
| --- | --- | --- |
| Radius | `--niu-radius-sm/md/lg/pill`：12 / 18 / 26 / 999px | 控件、按钮、容器、标签分级 |
| 强度 | `--niu-unit`：低 .65px / 中 1px / 高 1.35px | 只缩放底部厚度，不整体放大投影 |
| Flat | `--niu-flat`：0px | 标签等低强调元素 |
| Raised-1 | `--niu-raised-1`：2 × unit | 次级按钮与信息容器 |
| Raised-2 | `--niu-raised-2`：4 × unit | 主按钮与内容卡片 |
| Floating | `--niu-floating`：3 × unit，配独立环境阴影 | 弹窗、品牌容器；不靠更厚底边表达悬浮 |
| 光影 | `--niu-top-light/contact/ambient-raised/floating-shadow/inset` | 左上高光、底部接触、环境、浮层环境、内嵌阴影 |

三种表面各有 `--niu-{cream,sage,honey}-{face,light,outline,side}`，分别表示面色、左上面光、轮廓、底部侧面。Forest 是额外的强调按钮材质。边缘/侧面是从品牌色派生的实验材质色，不是新增品牌主色。

通用合成层：`--niu-face/face-light/outline/side/material-ink` 选择当前材质；`--niu-material-fill` 构建 145° 暖色渐变；`--niu-material-highlight/thickness/contact/ambient/shadow` 统一材质六要素。变量在每个材质节点重新求值，避免嵌套卡片导致按钮沿用父容器的已计算渐变或浮层阴影。禁用色集中在 `--niu-disabled-face/ink`。

卡片采用细暖色外轮廓与内部白色细边；图片保持 `object-fit: contain`、原始比例，展示区用内阴影形成层级。背景纸粒由 CSS 低透明径向图案生成，没有额外纹理位图。

### Motion

`--niu-hover-lift: -2px`、`--niu-pressed-drop: 2px`、`--niu-duration: 210ms`、`--niu-ease: cubic-bezier(.4,0,.2,1)`。Hover 只对精细指针开放，按压保持原生触控行为。

手动或系统 reduced-motion 将位移设为 0，过渡 token 设为 0ms，通知动画关闭，静态材质保留。现有全局系统 reduced-motion 的 `!important` 规则会将最终 computed transition 改为 0.01ms；检查按这一实际值验收，没有为实验增加新的 `!important`。

## 截图与验证

截图是本地 Chromium 开发服务器产物，位于忽略的 `artifacts/brand-v1/`，不进入 Git。

| 预览 | Current | Brand V1 |
| --- | --- | --- |
| 桌面完整样板间 | [桌面 Current](../artifacts/brand-v1/desktop-current.png) | [桌面 Brand](../artifacts/brand-v1/desktop-brand.png) |
| 手机完整样板间 | [手机 Current](../artifacts/brand-v1/mobile-current.png) | [手机 Brand](../artifacts/brand-v1/mobile-brand.png) |
| 桌面品牌卡片 | [Current 卡片](../artifacts/brand-v1/desktop-current-card.png) | [Brand 卡片](../artifacts/brand-v1/desktop-brand-card.png) |
| 手机品牌卡片 | [Current 卡片](../artifacts/brand-v1/mobile-current-card.png) | [Brand 卡片](../artifacts/brand-v1/mobile-brand-card.png) |

另有 `tablet-*`、`small-mobile-*`；桌面 `desktop-hover.png`、`desktop-pressed.png`、`desktop-depth-{low,medium,high}.png`；各屏宽 `*-reduced.png`、`*-modal.png`、`*-notification.png`。静态截图不需要鼠标悬浮即可看到表面、边缘、侧面和嵌入区域。

验收命令：

```sh
npx eslint components/design-lab/brand-v1 app/design-lab/brand-v1/page.tsx components/site-shell.tsx components/announcement-prompt.tsx components/point-feedback.tsx scripts/check-brand-showroom-ui.mjs
npm run typecheck
npm test -- tests/companion-toast-queue.test.ts tests/companion-theme.test.ts
node scripts/check-brand-showroom-ui.mjs
node scripts/check-design-lab-ui.mjs
git diff --check
```

浏览器测试结果以 [`artifacts/brand-v1/results.json`](../artifacts/brand-v1/results.json) 为准。覆盖 1440、820、390、320px；手机模拟触摸；检查图片加载、无横向溢出、模式内容相同、三档厚度、键盘焦点、Hover/Pressed、受控输入与 Tabs、减少动画、弹窗焦点与滚动锁、Tooltip、通知自动离开及模拟操作。脚本记录实验页的 API 请求、运行时异常和 Hydration 错误，并要求为空。

正式页面隔离检查选择首页 `.site-header`、用户中心 `.account-panel`、地图 `.niuzai-map-board`：对比首次直接进入页面与经样板间客户端跳转返回后的关键 computed styles 和区域截图，并检查 body 没有实验 token。这是选定区域的样式污染回归，不代表所有页面、登录态或业务流程的全面验收。测试 API 使用固定模拟响应，没有访问真实账号与数据库。

最终一轮四种屏宽全部通过，实验页 API 请求、运行时异常、Hydration 错误均为 0。三个正式页面选定区域的 computed styles 完全一致，截图变化像素比例均为 0。地图对比前移开鼠标，避免把原有省份悬浮提示计入静态样式差异。

相关 Vitest 为 2 个文件、10 项测试；ESLint、类型检查和 diff 格式检查通过。原有 Design Lab 在桌面、390、320px 的键盘、Rough.js、减少动画、模拟签到/播放与无 API 检查通过。

限制：使用 Chromium 模拟移动视口与触摸，未在真实 iOS / Android、Safari、Firefox 或读屏器验收；没有执行生产构建、网络性能/Lighthouse 测量或全站截图回归。不能据此报告生产包大小、FPS 或 Core Web Vitals。

## 文件清单与依赖

新增：

- `app/design-lab/brand-v1/page.tsx`
- `components/design-lab/brand-v1/{showroom.tsx,showroom.module.css,primitives.tsx,primitives.module.css,tokens.css}`
- `scripts/check-brand-showroom-ui.mjs`
- `docs/BRAND_SHOWROOM_V1.md`
- `docs/third-party/animal-island-ui-LICENSE.txt`

在此前未提交修改基础上追加：

- `components/site-shell.tsx`：已有实验页 shell 排除规则扩展到 `/design-lab/` 子路由。
- `components/announcement-prompt.tsx`、`components/point-feedback.tsx`：子实验路由不触发公告与正式积分反馈。
- `docs/code-map.md`：登记新路由及样式/测试归属。

原有 A/B/C JSX/CSS、首页、全局 CSS、账号 CSS、`AccountDialog` 源码、package.json 与锁文件均与本轮开始时哈希一致。工作区里原有 Rough.js 依赖、审计文档及 Design Lab 改动仍保留；它们不是本轮新增依赖或被回滚的内容。

**本轮新增依赖：0。** 复用 React/Next、lucide-react（ISC）、Rough.js（MIT）；测试复用 Playwright（Apache-2.0）、Sharp（Apache-2.0）及既有 Vitest。Animal Island UI 仅为 MIT 参考，不进入依赖树。

## 性能、样式与维护边界

新增样式全部限制在实验标记或 CSS Modules 类名中，无全局 Reset、字体声明或生产选择器覆写。Portal 仅标记自己的 dialog。没有 WebGL、持续逐帧动画或鼠标跟踪；装饰 Rough.js 延迟加载且只画一次；图片复用 Next Image 的尺寸提示与现有资源。

交互页需要客户端 JS，`AccountDialog` 从包含多个账号功能的模块导出：开发环境存在模块图开销，生产 Tree Shaking 的实际收益未测量；暂不为实验去拆正式业务模块。多层 box-shadow 和宽范围浮层阴影可能增加低端设备绘制成本，后续推广前应在真机与生产构建中测量。

CSS Custom Properties 是可共享基础，但各模块断点、装饰造型仍为样板间局部样式，不应整份复制到首页。主题色引用全局已有变量，后续品牌变量调整会联动，需重新做文字对比度检查。当前主要文字已检查，例如 Cream 上森林文字约 7.1:1、Honey 上 Ink 约 9:1；暖金卡片正文使用 Ink，避免次要灰字在暖金背景上对比度不足。完整渐变/状态/读屏可访问性审计尚未完成。

## 人工验收后推广建议

先确认默认中等厚度、三种材质、按钮状态、卡片与官方牛崽的协调性，以及手机上的密度。通过后先给首页低业务耦合的导航入口、展示按钮和外围卡片增加独立主题壳，保持 Link 语义、签到与媒体行为；以小范围开关逐块验证。

第二批再评估商城、用户中心、社区：商城保留购买/装备状态机，账号保留表单和认证，Vue 社区共享 CSS tokens 而不引入 React 原语。直播伴侣亮暗主题、荣誉和地图密集交互放在独立验收阶段。尚未形成这些模块的实施改动，也未开展全站替换。
