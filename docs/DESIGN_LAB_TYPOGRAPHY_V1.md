# Animal Island UI 字体体系补充实验 V1

日期：2026-11-03。访问 <http://127.0.0.1:3000/design-lab/brand-v1#typography>，在“字体模式”中选择 **Current 字体 / Island 字体**。原有 Current / Brand V1 材质切换独立保留。默认 Current，不下载实验字体；点击 Island 才注册并加载本地字体。

后续 [最终交互验收](DESIGN_LAB_FINAL_ACCEPTANCE_V1.md) 已将实验页默认字体改为 Island；本文原始 Current 零下载基线现通过 `?typography=current` 保留，字体对照及文件未移除。

本轮仅增加样板间字体对照与局部字体适配。正式页面、全局样式、依赖与锁文件、原有卡片 CSS、材质 tokens、图片和按钮 JSX 结构不变。未提交、未部署。

## 1. 官方规范与实际源码

沿用已审计的上游版本 3.0.0 / SHA `02fa9da20534d303a4757563102229847e15b3c6`，不是对未知后续版本的推测。已重新阅读 [官方 Skill](https://github.com/guokaigdg/animal-island-ui/blob/02fa9da20534d303a4757563102229847e15b3c6/skills/animal-island-ui-style/SKILL.md)、[Typography 规范](https://github.com/guokaigdg/animal-island-ui/blob/02fa9da20534d303a4757563102229847e15b3c6/docs/design-system/design-tokens.md)、设计规则、实际 `fonts.less`、字体变量与字体二进制元数据。

官方字体栈为 Nunito → Noto Sans SC → 系统中文回退。正文 500，按钮/导航/标题 600–700，强调数字 900，辅助/placeholder 可为 400。正文字距 .01em、按钮与标题 .02em。Nunito 的圆润主要体现于拉丁和数字；中文实际由 Noto Sans SC 渲染，不能把它等同于专门设计的中文圆体。

官方有两种加载路径：

- 消费库时，`animal-island-ui/style` 引入构建产物中的 `@font-face`，本地 WOFF2 通过相对 URL 加载，`font-display: swap`。不是仅声明 `font-family`。
- 独立复现时，文档示例使用 Google Fonts CSS，Nunito 请求 400/500/600/700/800/900，Noto Sans SC 请求 400/500/700。

**源码与文档的字重有差异**：实际包内 Nunito 只有 500/700/900，Noto Sans SC 只有 400/500/700。600、800 不对应独立静态文件。本文以 [实际字体源码](https://github.com/guokaigdg/animal-island-ui/blob/02fa9da20534d303a4757563102229847e15b3c6/src/styles/fonts.less) 和二进制 `OS/2.usWeightClass` 为准。

原始 `fonts.less` 同时声明 Noto 的拉丁与中文文件，且同家族同字重没有 `unicode-range` 区分；后出现的中文 face 可优先匹配，其中文文件本身也包含拉丁字符。不能把 9 条声明误报为每次必定下载 9 个文件。本轮使用完整原始中文文件配 Nunito，不再复制冗余的 Noto 拉丁文件。

## 2. 文件体积、字重与许可

| 官方文件 | 字重 | 字节数 | 本轮采用 |
| --- | --- | ---: | --- |
| nunito-latin-500-normal.woff2 | 500 | 16,428 | 是 |
| nunito-latin-700-normal.woff2 | 700 | 16,228 | 是 |
| nunito-latin-900-normal.woff2 | 900 | 16,676 | 是 |
| noto-sans-sc-chinese-simplified-400-normal.woff2 | 400 | 1,142,552 | 是 |
| noto-sans-sc-chinese-simplified-500-normal.woff2 | 500 | 1,159,128 | 是 |
| noto-sans-sc-chinese-simplified-700-normal.woff2 | 700 | 1,172,244 | 是 |
| noto-sans-sc-latin-400-normal.woff2 | 400 | 13,304 | 否 |
| noto-sans-sc-latin-500-normal.woff2 | 500 | 13,324 | 否 |
| noto-sans-sc-latin-700-normal.woff2 | 700 | 13,416 | 否 |

原始 9 文件共 **3,563,300 字节**；本轮 6 文件共 **3,523,256 字节，约 3.36 MiB**。这是已压缩 WOFF2 文件/响应体大小，不是内存解码成本。原始 Nunito 文件 cmap 约 230 字符，中文文件 cmap 7,946 字符，不等于全 Unicode 中文覆盖。

字体均为 **SIL Open Font License 1.1**，与组件库 MIT 分开处理。相邻保留 [Nunito OFL](../public/design-lab/fonts/island-v1/Nunito-OFL.txt)、[Noto Sans SC OFL](../public/design-lab/fonts/island-v1/NotoSansSC-OFL.txt)。版权与文件内部 name 元数据一致，原始二进制未修改；[sources.json](../public/design-lab/fonts/island-v1/sources.json) 记录每个原始文件大小、SHA-256、采用状态和固定来源。本轮没有安装 npm 字体包或组件库，也没有额外加入另一款中文字体。

## 3. Current 原本实际用了什么

补充前样板间 `--niu-font` 指向主站 `--font-sans-cn` 系统字体栈；Hero 与品牌标题另外使用 Songti / Noto Serif CJK SC / serif，本轮默认 Current 完整保留这些规则。装饰性的手写旁注继续使用本机楷体，不把它们作为功能控件字体。

项目其他账号组件已有 `next/font/google` 的 Noto Sans SC 声明，但它不代表样板间已经应用了该字体。补充后的默认 Current 与原规则一致；浏览器 CDP 的实际字形来源证实：此 Linux 环境的品牌标题来自 **系统 Noto Serif CJK SC**，拉丁样本来自 **系统 Noto Sans CJK SC**，`isCustomFont: false`。没有实验字体请求，Nunito 没有实际应用。其他操作系统的 Current 会按原有系统栈得到不同字体。

## 4. 实验实现与局部边界

- 新增 `TypographyStudy`，同样的中文标题、正文、标签、英文、数字展示两种文字颜色：现有深森林绿、官方暖棕 `#794f27`。暖棕只用于新增样本，原有卡片颜色不变；原有按钮同时随字体模式切换，保持文字和按钮结构。
- Island 使用独立 CSS 字体别名 `Niu Island Nunito` / `Niu Island Noto`，不污染已有同名字体或 Next 生成字体。别名不是修改字体文件名称。
- 首次点击通过 FontFace API 注册并加载 6 个本地文件，`display: swap`；文字立即使用系统回退。未采用外部 CDN、全局 CSS `@import`、全站 preload，也没有放宽 CSP。
- 在实验根元素及其弹窗桥接类中改变 font-family、角色字重、字距与 `font-synthesis: none`。保留字号、行高、padding、radius、背景、描边、阴影、原图、布局规则与交互逻辑。按钮与模块标题 700、正文 500、数字 900。
- Nunito 的 900 是实际文件；中文最高 700，未提供的中文 800/900 会由 CSS 字体匹配选 700，不做人工粗体，也不宣称中文已有原生 900。
- Portal 弹窗局部携带字体类，关闭清理。返回正式首页后没有 Island 标记，body 字体仍为正式页面原字体。
- 切回 Current 恢复原字体及其度量，不删除已完成下载的浏览器缓存；再次切 Island 不重复请求。切回时若首批下载仍在进行，不会承诺取消已发出的请求。
- 完整下载失败时删除此次注册的 faces，保留系统回退和错误提示；再次选择 Island 可重试。

## 5. 截图

| 预览 | Current | Island |
| --- | --- | --- |
| 桌面完整组件页 | [Current](../artifacts/typography/desktop-current.png) | [Island](../artifacts/typography/desktop-island.png) |
| 桌面文字样本 | [Current](../artifacts/typography/desktop-current-specimen.png) | [Island](../artifacts/typography/desktop-island-specimen.png) |
| 390px 手机完整页 | [Current](../artifacts/typography/mobile-current.png) | [Island](../artifacts/typography/mobile-island.png) |
| 390px 手机文字样本 | [Current](../artifacts/typography/mobile-current-specimen.png) | [Island](../artifacts/typography/mobile-island-specimen.png) |
| 320px 完整页 | [Current](../artifacts/typography/small-mobile-current.png) | [Island](../artifacts/typography/small-mobile-island.png) |

另有 [首次加载回退](../artifacts/typography/mobile-loading-fallback.png)、[下载失败回退](../artifacts/typography/mobile-download-failed.png)。截图和 JSON 在被 Git 忽略的本地 `artifacts/typography/`，不进入提交。

## 6. 实际加载与回退结果

使用 `CSS.getPlatformFontsForNode` 检查渲染字形来源，结合请求日志和 Resource Timing，**没有仅凭 computed font-family 或 `document.fonts.check()` 判定成功**。

- Current：0 个实验字体请求。
- Island：6 个同源字体请求，响应体大小逐一等于文件大小。三种屏宽均确认中文标题/正文由自定义 Noto Sans SC 贡献字形，拉丁与数字由自定义 Nunito 贡献字形。数字样本 computed 字重为 900、正文 500，弹窗标题也实际使用自定义中文字体。
- 文件内部家族名含 `Nunito ExtraLight Medium/Black`、`Noto Sans SC Thin/Thin Medium`，CDP 会原样显示这些上游元数据；这不等于渲染成了细体，必须结合 OS/2 字重、具体文件、PostScript 名和 CSS 字重判断。
- 首次加载：人为暂停字体请求时，文字正常显示系统字体；释放请求后切到自定义字体。回退截图由 CDP 直接截取，避免截图工具等待字体完成而伪造“加载中”的画面。
- 生僻字 `𠮷` 不在这份中文子集中：实际渲染使用系统回退，同时常用字仍由自定义字体渲染。此测试只证明环境中该字符的回退链，不保证所有 Unicode 生僻字都有本机字体。
- 全部请求失败：仍可读，错误状态清晰；恢复网络后重试成功。
- 桌面、390px、320px 均无横向溢出，键盘可切换字体，原有内容一致；切回 Current 的受测尺寸与 computed styles 完全恢复。

证据：[浏览器结果 JSON](../artifacts/typography/results.json)，包含字形来源、每个文件的响应大小与 timing、两模式布局数值、LayoutShift entries。未发生实验业务 API 请求、运行时异常或 Hydration 错误。

## 7. 布局与性能影响

**没有改现有卡片尺寸规则，但实际字形度量不是零变化。** 同一桌面/手机视口测得：

| 项目 | 字体切换后的变化 |
| --- | --- |
| 三张信息/内容/重点卡片 | 宽度不变；桌面高度不变；手机基础信息卡约 -0.80px，其余两张不变 |
| 完整品牌卡片 | 宽度不变，高度约 +1.09px |
| 品牌标题 | 三种屏宽的原有行高、标题区域高度不变 |
| 暖金品牌操作按钮 | 高度仍为 48px；内在宽度约 +1.81px |
| 卡片 paint 与几何规则 | 原有字号、行高、padding、radius、背景、描边和阴影均一致 |

这里没有为追求数字“完全不变”添加固定高度、裁切文字或重设按钮尺寸。新字体可能在其他内容/系统中引起不同换行，应在推广前用真实长标题和本机系统字体比较。320px 的品牌标题原本就有自然折行，本轮未修改容器或为实验缩小字号。

本地 Chromium、禁用缓存后，释放被测试暂停的请求到六个文件完成加载约百毫秒；各次实际值见 JSON。**这不是公网首屏、移动网络或生产性能指标**：Resource Timing 含测试门控等待，不能当成 CDN 延迟。测试记录的布局位移发生在手动操作期间，带 `hadRecentInput`；不能据此声称线上 CLS 为 0。未执行 Lighthouse、生产构建或真机内存分析。

下载预算是主要成本：仅中文三个字重就约 3.31 MiB。冷缓存、低速网络和移动内存可能受影响；WOFF2 传输体积不等于字体解码后的内存。由于本轮是明确的按需字体试验，选择完整原始文件以便验证动态输入与回退，没有用只包含截图文案的小子集冒充完整字体能力。

## 8. 修改文件与验证

新增：

- `components/design-lab/brand-v1/island-fonts.ts`：仅用户选择时执行的加载与重试。
- `components/design-lab/brand-v1/typography-study.tsx`：对比控制与文字样本。
- `components/design-lab/brand-v1/typography.module.css`：局部字体角色和新样本样式。
- `public/design-lab/fonts/island-v1/`：6 个原始 WOFF2、2 个 OFL、来源哈希清单。
- `scripts/check-design-lab-typography-ui.mjs`：实际字形、请求、回退、布局、截图与重试检查。
- `docs/DESIGN_LAB_TYPOGRAPHY_V1.md`：本报告。

追加修改：`showroom.tsx` 接入独立字体状态和对照模块；`primitives.tsx` 为实验 Portal 桥接字体类；`docs/code-map.md` 登记归属；`docs/BRAND_SHOWROOM_V1.md` 链接本补充实验。

验证命令：

```sh
npx eslint components/design-lab/brand-v1 scripts/check-design-lab-typography-ui.mjs
npm run typecheck
node scripts/check-design-lab-typography-ui.mjs
node scripts/check-brand-showroom-ui.mjs
git diff --check
```

字体专项浏览器检查已通过三种屏宽、实际字形来源、首次加载、字体失败/恢复、生僻字回退、无溢出、模式恢复与弹窗主题继承。ESLint、类型检查通过。原有样板间回归也已通过 1440/820/390/320px 的交互、键盘、减少动画、弹窗与提示检查；首页、账号、地图选定区域的关键样式一致，截图变化像素比例均为 0。

浏览器为本地 Chromium，手机是视口与触摸模拟；没有声称真实 iOS/Android、Safari、Firefox 或读屏器通过。

## 9. 推荐方案

**建议保留这组 Island 作为下一阶段品牌 UI 字体候选，但暂不全站启用当前 3.36 MiB 的加载方案。** Nunito 的圆润数字和英文明显改善游戏控件的亲和感；Noto Sans SC 用 500 正文与 700 标题，可以让现有实体卡片更统一、更像现代游戏 UI，同时保持中文清晰。它并不是中文圆体方案，不应为追求“圆”继续加粗小字。

若人工认可视觉方向，先评估真实页面所需字重：重点保留 Nunito 700/900 与中文 500/700，400 仅在有明确辅助文本需求时保留；中文使用许可允许的 Unicode 分片或完整覆盖的可变字体方案，并实测缓存、缺字与长内容。不能把只有实验文案的裁切字库直接用于动态社区、昵称或公告。是否采用变量字体还需比较真实文件体积和实际字重，不能预设一定更小。

生产接入应采用可重复的构建/本地字体机制与明确的页面加载范围，避免将本次用于验证的六文件显式 `.load()` 直接搬到根布局。先验证首页低耦合展示区，再决定是否推广；本轮到字体实验为止。

**后续（2026-11-03）**：正式首页已按此方向落地生产字体：只保留 Nunito 700/900 与 Noto Sans SC 700 三个子集，共 56,096 B，用 `unicode-range` 限定字形并回退系统字体，未进入根布局。方案、实测请求与布局位移见 [正式首页迁移 V1](BRAND_V1_HOME_MIGRATION_V1.md) §3。
