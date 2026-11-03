# Design Lab 最终交互验收 V1

日期：2026-11-03。入口：<http://127.0.0.1:3000/design-lab/brand-v1#day-experience>。

后续修复见 [Brand V1 导航与上线前验收](BRAND_V1_NAV_PREFLIGHT.md)：导航已收紧，常驻金色外圈已修复；生产构建仍有音频缺失阻塞，不能将本报告作为正式首页完成或发布就绪证明。

在已有 Brand V1 样板间追加 **07 / 牛棚的一天 · 真实交互体验**，保留 01–06、原有 A/B/C、材质、深度、减少动画和字体对照。没有重新设计已经验收的品牌卡片。

本轮默认推荐 **Brand V1 + Island + 中等厚度**。当前字体可随时切回；需要复现此前“初次进入不下载实验字体”的基线，可打开 <http://127.0.0.1:3000/design-lab/brand-v1?typography=current#day-experience>。默认字体变更仅作用于实验页。

## 1. 操作流程

| 场景 | 可操作行为 | 状态与约束 |
| --- | --- | --- |
| 进入牛棚 | 首页、互动、弹幕、工具、更多、模拟住客头像 | 本地选中态、44px 以上点击高度、实体 Hover/Pressed；不跳转真实页面或读取账号 |
| 下拉菜单 | 互动选择三类内容；更多选择说明入口 | 上/下方向键、Home/End、Enter、Escape、Tab；外部点击关闭，Escape/选中后归还触发按钮，外部点击不抢回焦点 |
| 签到 | 暖金按钮 → 确认弹窗 → 取消或确认 | 初始连续 7 天；取消/关闭保持 7，确认变 8；同步 ref 防重复确认，按钮禁用；确认后焦点到“查看签到提示” |
| 通知 | 签到成功、重播、手动关闭、自动退出 | 固定成功文案；专属队列实例，不消费积分通知；独立持久 live region，视觉 Toast 不重复播报 |
| Tabs | 牛棚日常、我的勋章、陪伴记录 | 复用 ARIA Tabs 与键盘逻辑；面板自然换行，静态标签低强调，减少动画关闭过渡 |
| 搜索与表单 | 中英数混排搜索、类型 Select、收藏 Checkbox、启用 Switch | 本地三条数据；32 字符校验、错误关联、组合输入保护、禁用与恢复、无结果提示 |
| 验收总览 | 同内容切 Current/Brand、Current/Island，查看实时操作状态 | 显示菜单、弹窗、通知、Tab、天数、结果数量；链接回现有按钮三态，避免重复建设 |

“收起体验 / 继续体验”只隐藏内容，不卸载或重置状态。“重置这一天”明确恢复签到、导航、标签、搜索和提示状态，保留全页视觉、字体、强度与动画设置。所有数据刷新后重置，不使用真实签到、积分、购买或支付 API。

## 2. 复用与新增

继续按 [审计报告](ANIMAL_ISLAND_UI_AUDIT_V1.md) 的选择性参考策略，重新核对已有官方 Skill 和本地实现；没有安装完整 Animal Island UI。官方原生组件的 Card/字体/图标等限制与本项目适配的差异仍沿用审计结论，不宣称完全遵循上游全部视觉契约。

| 能力 | 实施方式 |
| --- | --- |
| Button、Surface、Tag、Switch、Tabs | 直接复用现有 Design Lab 封装与 `--niu-*` tokens |
| Modal | 复用 `BrandModal` → `AccountDialog`，只增加可选标题；原生顶层、业务优先级、滚动锁保持原实现，继续复用局部焦点约束和主题桥接 |
| Toast | 提取已有视觉为 `BrandToast`，原 `BrandNotification` 继续调用；场景使用现有 `CompanionToastQueue` 的独立实例 |
| 手动关闭 | 原队列没有公共 dismiss，新增局部适配器只控制实验实例的退出/清理，不修改业务队列 API 或通知 Provider |
| Dropdown | 现有 `SiteNavigation` 直接包含社区状态请求、真实路由和账号入口，不能无接口地直接挂载；新增局部 `DayDropdown`，复用 BrandButton 和浮层材质，不复制业务导航逻辑 |
| 字体 | 复用已许可的 Nunito/Noto Sans SC 本地文件和加载函数，未新增字体文件、字体家族或字体依赖 |
| 美术与图标 | 原官方牛崽图片、现有 lucide-react；不改图片内容、不用 Emoji 替代 |

## 3. 视觉与字体

奶油白容器、森林绿当前项、鼠尾草绿辅助控件、暖金签到按钮共享左上高光、细边缘、分级侧面和接触阴影。正文/标签为 Flat，导航次级按钮和普通容器为 Raised-1，首页选中与签到主按钮为 Raised-2，菜单、Modal、Toast 为 Floating；没有把所有组件统一加厚。

新增区域全部使用已有 tokens，错误文字仅增加局部语义变量 `--day-danger`。未修改主品牌色。字体对比在相同 Brand V1 材质下进行，不更改文字颜色或字号；中文、English、数字、长标题均在同一流程中验证。

实际字形来源通过 Chrome DevTools Protocol `CSS.getPlatformFontsForNode` 验证：导航中文与弹窗正文来自自定义 **Noto Sans SC**，连续天数数字来自自定义 **Nunito**。默认 CSS 字体栈声明本身没有被当作“已加载”的证据。中文字重文件最高 700，强调数字使用实际 Nunito 900，继续关闭人工加粗。

默认 Island 会在实验页挂载后加载此前的 6 个文件，约 **3.36 MiB**。此前按需 Current 基线通过查询参数继续保留；切回 Current 不撤回已经开始的字体请求。没有将字体放入根布局、全站 preload 或业务页面样式。

字体首次加载测试暂停请求，验证系统字体先显示，再释放并检查尺寸/位置。手机版字体状态文案预留两行高度，避免提示文案长短额外推挤页面；本轮冷加载抽样中，导航按钮宽度和 48px 高度不变；相对视口纵向位置变化约为桌面 +1.00px、390px 手机 +1.20px。实际切换数据记录在结果 JSON，不能据此宣称生产 CLS 为零。完整资源/字重/许可说明见 [字体报告](DESIGN_LAB_TYPOGRAPHY_V1.md)。

## 4. 截图

以下均为本地真实浏览器截图，文件位于忽略的 `artifacts/design-lab-day/`。

| 对比 | 1440px 桌面 | 390px 手机 |
| --- | --- | --- |
| Brand V1 / Island，完整场景 | [查看](../artifacts/design-lab-day/desktop-brand-island.png) | [查看](../artifacts/design-lab-day/mobile-brand-island.png) |
| Current 视觉 / Island | [查看](../artifacts/design-lab-day/desktop-current-island.png) | [查看](../artifacts/design-lab-day/mobile-current-island.png) |
| Brand V1 / Current 字体 | [查看](../artifacts/design-lab-day/desktop-brand-current-font.png) | [查看](../artifacts/design-lab-day/mobile-brand-current-font.png) |
| Dropdown 展开 | [查看](../artifacts/design-lab-day/desktop-dropdown.png) | [查看](../artifacts/design-lab-day/mobile-dropdown.png) |
| 签到确认 Modal | [查看](../artifacts/design-lab-day/desktop-modal.png) | [查看](../artifacts/design-lab-day/mobile-modal.png) |
| 签到成功 Toast | [查看](../artifacts/design-lab-day/desktop-toast.png) | [查看](../artifacts/design-lab-day/mobile-toast.png) |
| Tabs 与验收总览 | [查看](../artifacts/design-lab-day/desktop-tabs-and-overview.png) | [查看](../artifacts/design-lab-day/mobile-tabs-and-overview.png) |
| 系统减少动画 | [查看](../artifacts/design-lab-day/desktop-reduced.png) | [查看](../artifacts/design-lab-day/mobile-reduced.png) |

主按钮三种状态复用原模块 01：[默认与三态](../artifacts/brand-v1/desktop-depth-medium.png)、[实际 Hover](../artifacts/brand-v1/desktop-hover.png)、[实际 Pressed](../artifacts/brand-v1/desktop-pressed.png)。

另有 `tablet-*`（1024px）、`small-mobile-*`（320px）、`font-loading-{1440,390}.png`。已有主按钮三态仍在模块 01，交互总览提供返回链接；不另建一套三态按钮。

## 5. 可访问性与测试证据

核心脚本：`scripts/check-design-lab-day-ui.mjs`。结果：[JSON](../artifacts/design-lab-day/results.json)。

四种视口 **1440 / 1024 / 390 / 320px** 验证完整流程，手机使用 Chromium 触摸/视口模拟。场景只使用本地状态；浏览器记录实验 API 请求、运行时异常、Hydration 错误并要求为空。

- Tab、Enter、Space 可操作；导航、菜单、表单有可见焦点。
- 下拉支持方向键循环、Home/End、选中态、Escape/外部关闭；Tab 关闭后到下一导航项，Shift+Tab 回触发按钮，避免删除菜单后焦点落到 body。
- 菜单仅在展开时建立 `aria-controls` 引用，隐藏内容保留 DOM；原 `aria-haspopup` 与 `aria-expanded` 始终明确。
- 原生 Modal 的 Tab/Shift+Tab 均约束在弹窗，Escape、取消和确认均有焦点恢复；body 滚动锁恢复。
- 取消、重开、重复确认、折叠重开后签到状态一致；不会二次累加。
- Toast 自动退出、键盘手动关闭和焦点归还均检查；独立礼貌 live region 不与视觉通知重复播报。
- Tabs 支持方向键/Home，长中文和混排自然换行；没有横向溢出。
- 中文组合期间 Enter 不提交；结束后正常搜索。测试通过合成 composition 事件验证保护逻辑，不声称已经连接真实操作系统输入法。
- 错误有 `aria-invalid`、`aria-describedby` 与可见提示；搜索禁用时原生 input/select/checkbox/submit 均禁用，Switch 仍可恢复。
- 可见可用按钮、链接、输入框与 Select 高度至少 44px；小尺寸 Checkbox 的关联 label 提供点击区域。
- 手动和系统 reduced-motion 关闭菜单/面板/Toast 动画。检查曾发现 Toast 的阶段选择器覆盖了系统减少动画规则，已在实验 CSS 中修复为同等选择器优先级；不是把失败项从测试移除。

使用项目已有 axe-core，在每种视口的默认、Dropdown、Modal、Toast、错误状态检查 WCAG 2 A/AA 与 2.1 AA 标签规则。**自动工具的违规为 0 不等于完整 WCAG 认证**：渐变、纸粒与多层表面使 `color-contrast` 留有人工复核项；展开菜单的动态 `aria-controls` 也被 axe 标记为 `controlsWithinPopup` 待复核。后者已补充真实 DOM 断言，逐一确认 ID 存在、目标为可见 menu、展开属性匹配，结果随 JSON 保存，没有仅因工具未报违规就忽略引用关系。

为补充该限制，测试另按当前 tokens 计算主要不透明底色组合，要求均至少 4.5:1：

| 文字 / 表面 | 对比度约值 |
| --- | ---: |
| Ink / Cream | 12.17:1 |
| 次要文字 / Cream | 5.40:1 |
| 次要文字 / Paper | 5.04:1 |
| Forest / Sage | 6.37:1 |
| Cream / Forest | 7.12:1 |
| Ink / Honey | 8.99:1 |
| 错误文字 / Cream | 6.40:1 |

禁用文字不按普通正文对比度要求宣称合规。上述色值计算不替代对所有渐变像素、字形边缘、读屏行为的全面人工审计。

## 6. 修改文件

新增：

- `components/design-lab/brand-v1/day-experience.tsx`
- `components/design-lab/brand-v1/day-dropdown.tsx`
- `components/design-lab/brand-v1/day-experience.module.css`
- `components/design-lab/brand-v1/use-day-toast.ts`
- `scripts/check-design-lab-day-ui.mjs`
- `docs/DESIGN_LAB_FINAL_ACCEPTANCE_V1.md`

在既有未提交内容上追加：

- `app/design-lab/brand-v1/page.tsx`：实验字体初始模式参数，默认 Island。
- `showroom.tsx`：初始字体加载、挂载 07、复用全页控制；品牌卡片 JSX 原样保留。
- `primitives.tsx`：Button 接收 React 19 原生 ref；Modal 可选标题；共享 Toast 视觉。
- `primitives.module.css`：可选关闭按钮、通知文本换行、修复系统减少动画。
- `typography.module.css`：手机版字体加载状态文案预留高度。
- `island-fonts.ts`：说明更新，字体文件与许可不变。
- `scripts/check-design-lab-typography-ui.mjs`：使用显式 Current 基线；与原样板间脚本一起更新新增图片的可见懒加载检查。
- `scripts/check-brand-showroom-ui.mjs`：可见图片滚动加载，避免把窄屏隐藏的图片误报为加载失败。
- `docs/code-map.md`、前两份实验说明：登记最终场景与新默认值。

本轮未新增依赖；未修改 package.json、锁文件、正式首页、全局 CSS、业务导航/账号/通知队列、API、数据库、权限或媒体资源。原有 A/B/C 与品牌卡片 JSX、材质 tokens、卡片样式均保留。工作区原先的未提交内容未回滚或覆盖。

## 7. 执行的检查

```sh
npx eslint components/design-lab/brand-v1 app/design-lab/brand-v1/page.tsx scripts/check-design-lab-day-ui.mjs scripts/check-brand-showroom-ui.mjs scripts/check-design-lab-typography-ui.mjs
npm run typecheck
npm test -- tests/companion-toast-queue.test.ts tests/companion-theme.test.ts
node scripts/check-design-lab-day-ui.mjs
node scripts/check-design-lab-typography-ui.mjs
node scripts/check-brand-showroom-ui.mjs
git diff --check
```

相关单元测试 2 个文件 / 10 项通过；ESLint、类型检查、最终流程四种屏宽与字体专项三种屏宽均通过。最终流程包含 20 次 axe 状态扫描，自动违规均为 0；动态引用逐项通过 DOM 验证，七组文字/表面色值的最低对比度为 5.04:1。原样板间四屏回归和首页/账号/地图选定区域隔离检查也通过，三个区域截图变化像素比例均为 0。浏览器实验 API 请求、运行时异常和 Hydration 错误均为 0。结果以本轮 JSON 为准，不将中间失败执行作为通过证据。

## 8. 尚未完成的生产级验证与风险

1. 当前实验字体预算仍约 3.36 MiB，默认 Island 只限 Design Lab。正式页面应先比较 Unicode 分片、真实所需字重与缓存方案，避免直接复制六文件显式加载到根布局。
2. 未进行真机 iOS/Android、Safari、Firefox、真实中文输入法和读屏器测试。现有结果为 Chromium 与合成输入事件，不能外推全部平台。
3. axe 对渐变背景的颜色存在人工复核项；已补主要 tokens 色值检查，但未完成全部像素与辅助技术审计。
4. 未执行生产构建、Lighthouse、低端设备帧率/字体内存测量；没有编造 bundle、CLS 或 FPS 数据。
5. 演示 Dropdown 与搜索不是生产路由/服务组件的直接替代品。日后接入首页必须保留 Link 语义、真实状态、公告/账号优先级与业务行为，不能把本地状态模拟直接替换线上逻辑。

## 9. 是否进入首页改造

**建议进入受控的小范围首页改造阶段，但不建议把当前实验实现直接整体上线。** 已有材质、字体角色与交互原语能支持完整本地流程，并具备可验证的键盘、焦点和减少动画行为。下一阶段首个任务应是生产字体预算及真实设备验证，再挑导航入口、展示按钮和外围容器逐块试点；签到、支付、账号、媒体与社区状态机继续保留。

本轮到最终交互实验为止，等待人工验收。没有开展正式首页改造，没有提交 commit 或部署。
