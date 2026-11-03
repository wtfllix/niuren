# 三千牛棚 · 融合风组件试点 V1

实验入口：`/design-lab`。独立视觉试验，不加入正式导航、不替换首页，不写业务数据。页面 metadata 设置 `noindex, nofollow`，但不构成访问控制。未提交 commit、未部署；全站方案等待人工确认后再制定。

## 依赖与复用审计

下表为当前 lockfile 实际版本，而非 package.json 的范围下限。

| 能力 | 已有实现 / 版本 | 本次处理 |
| --- | --- | --- |
| 框架 | Next 16.3.1、React / React DOM 19.2.8 | 沿用 App Router、客户端交互边界 |
| 样式 | Tailwind 4.3.3、`@tailwindcss/postcss`；`app/globals.css` | v4 CSS-first，未发现独立 Tailwind 配置文件；新增样式仅放 CSS Module |
| 导航 / 按钮 | `SiteNavigation`、`.nav-bubble`、`.primary-button`、`HomeCheckinPill` | 原版按钮直接复用 `.primary-button`；签到已有业务请求，因此只复用视觉思路，实验用本地 React state |
| 卡片 | `PersonCard`、`.directory-card`、`.polaroid` | 原版与新版均复用 `PersonCard`，相同模拟内容，新版只做局部材质覆盖；拦截演示链接避免进入不存在的人物页 |
| 轮播 | `MomentReplay`，仓库内部 React 实现 | 保留已有能力，不新装轮播库，也不在试验中加载真实媒体组件 |
| 动画 | 原生 CSS transition / keyframes | 悬浮、按压继续使用 CSS；未发现 Motion、Framer Motion、GSAP、Embla、Swiper、Radix、shadcn 依赖 |
| 图标 | lucide-react 1.41.0（ISC）、`components/icons.tsx` | 复用 lucide 与 `PersonCard` 内现有图标 |
| 3D | three 0.187.0（MIT）、matter-js 0.20.0（MIT）用于已有功能 | 实验页不导入，不创建 WebGL / 物理循环 |
| 品牌 | 当前全局 `--paper`、`--stamp`、`--forest`、`--ink` 等；官方 `site-brand.png`、`companion/cow/active.png` | 直接复用，不生成替代牛崽形象 |

## 候选组件、许可与兼容性

| 候选 | 许可与客户端约束 | 决策 |
| --- | --- | --- |
| [shadcn/ui](https://github.com/shadcn-ui/ui/blob/main/LICENSE.md) | MIT；[官方 React 19 说明](https://ui.shadcn.com/docs/react-19)；简单按钮不强制客户端，交互组件取决于所选原语 | 当前已有按钮与卡片，不运行脚手架、不安装重复组件 |
| [Aceternity 3D Card Effect](https://ui.aceternity.com/components/3d-card-effect) | 依赖客户端鼠标事件和 transform；[站点许可](https://ui.aceternity.com/licence)对商业产品有专门条款，不能把整站模板一概视为 MIT | 只参考层次思路，未复制其代码、资源或模板；实验不做跟随鼠标倾斜，无其运行时依赖 |
| [Motion](https://motion.dev/docs/react-use-reduced-motion) 14.9.0 | npm 元数据 MIT；React / React DOM peer 支持 18、19；手势与浏览器偏好需要客户端 | CSS 已满足此次交互，不新增动画包 |
| [Rough.js](https://github.com/rough-stuff/rough) 4.6.6 | MIT；无 React peer 约束，自带 TS 类型；SVG 绘制需要 DOM | 唯一新增直接依赖，精确锁定版本，在 `useEffect` 内动态加载，固定 seed 绘制曲线与椭圆装饰 |
| [Rough Notation](https://github.com/rough-stuff/rough-notation) 0.5.1 | MIT；标注需要 DOM 测量及客户端生命周期 | 本次不安装，标题静态下划线由 CSS 完成 |

新增传递依赖共 4 个，均为 MIT：`hachure-fill@0.5.2`、`path-data-parser@0.1.0`、`points-on-curve@0.2.0`、`points-on-path@0.2.1`。许可依据安装包 `package.json` / LICENSE 与 lockfile；保留 npm 包内许可，无第三方源码 vendoring。

## 实验内容与交互

- 01：网站原版按钮并列 2 / 4 / 7 px 三档实体按钮，4 px 为试点建议值；同文案便于比较。
- 02：签到有按压反馈、模拟完成、禁用及重置状态。计数仅在组件内保存，刷新清空。
- 03：带内高光、实体边缘和柔和投影的媒体卡片。播放键仅切换演示状态，无实际播放器和媒体流量。
- 04：同一 `PersonCard`、同一牛崽图片与内容的原版 / 新版卡片对照。
- Hero：官方牛崽 + Rough.js 椭圆线 + 现代浅实体容器。签到底部另有 Rough.js 手绘曲线。

`design-lab.module.css` 顶层集中定义材质变量（surface、edge、highlight、shade、card-shadow、radius、duration、ease、sketch-ink）；按钮 `--depth` 控制厚度。品牌主色继承全站已有变量。

页面“减少动画”可主动关闭移动和过渡；系统 `prefers-reduced-motion: reduce` 始终优先，页面开关不能覆盖系统偏好。保留静态阴影、即时颜色及状态反馈。无循环装饰动画、无大角度卡片倾斜、无玻璃及发光效果。键盘可操作，保留 focus-visible，主要按钮点击区域不小于 44 px。

## 性能影响

- Rough.js 只由实验组件动态 import，浏览器挂载后绘制两个 SVG，固定 seed、无动画循环或逐帧重绘；导入失败时保留初始 SVG。
- 本地 `rough.esm.js` 为 27,748 B，gzip 8,931 B。这是包入口文件测量，不是 Next 生产构建的最终增量。
- 牛崽原图通过 `next/image` 设置尺寸与响应式 sizes；多处复用同一素材，仍存在图片解码和请求成本。
- 客户端交互用局部 state，新增包不由首页组件导入。共享 shell / 公告 / 积分提示仅各增加实验路由排除判断。
- 根布局的已有共享模块仍会被构建系统解析；本次没有为了试验重构全站布局。完整生产构建和性能基准不属于已通过的浏览器检查，不能将开发环境数字当作生产包测量。

## 修改清单

| 文件 | 用途 |
| --- | --- |
| `app/design-lab/page.tsx` | 独立路由与 noindex metadata |
| `components/design-lab/design-lab.tsx` | 模拟交互、复用卡片、客户端 Rough.js |
| `components/design-lab/design-lab.module.css` | 局部材质、响应式及减少动画 |
| `components/site-shell.tsx` | 实验页隐藏全站导航状态、背景装饰、音乐与 footer |
| `components/announcement-prompt.tsx` | 实验页跳过公告请求 / 弹窗 |
| `components/point-feedback.tsx` | 实验页跳过历史积分通知读取 / 确认 |
| `package.json`、`package-lock.json` | Rough.js 与 4 个传递依赖 |
| `scripts/check-design-lab-ui.mjs` | 浏览器交互验收和截图 |
| `docs/code-map.md` | 登记稳定实验路由归属 |
| `docs/DESIGN_LAB_V1.md` | 本报告 |

没有改动业务接口、数据库、认证逻辑或正式首页。开始工作时 Git 工作区干净；没有覆盖既有未提交改动。

## 本地运行与验收

```sh
env ALLOW_MISSING_AUDIO_FILES=true npm run dev -- --webpack --hostname 127.0.0.1 --port 3000
node scripts/check-design-lab-ui.mjs
```

此 worktree 未包含 Git 忽略的音频，预览使用仓库已有的开发开关。默认 Turbopack 遇到现有账号通行证 Google 字体内部模块解析错误，因此验收使用 webpack；不修改相关业务组件。首次编译可能等待既有 Google 字体下载。

验收脚本检查 1440×1080、390×844、320×740：无横向溢出、图片成功加载、Rough.js SVG 成功绘制、键盘激活 / 焦点、按钮悬浮 / 按压、签到完成 / 重置、媒体状态、本地示例链接、页面开关与系统减少动画。捕获所有 `/api/` 请求，要求为零，并检查浏览器运行错误。

截图输出在 Git 忽略的 `artifacts/design-lab/`：

- `desktop-motion.png`、`mobile-motion.png`、`small-mobile-motion.png`：完整页面，含按钮三档和卡片原版 / 新版对照。
- `desktop-hover.png`、`desktop-pressed.png`：相同实体按钮悬浮与按压帧。
- `desktop-reduced-manual.png`、`mobile-reduced-manual.png`、`small-mobile-reduced-manual.png`：页面开关减少动画。
- `desktop-reduced-system.png`、`mobile-reduced-system.png`、`small-mobile-reduced-system.png`：系统减少动画。
- `results.json`：各设备结果、运行错误和 API 请求记录。

截图是静态帧；过渡是否禁用由浏览器 computed style 与交互断言验证，不用静态图片代替动画行为验证。

本次结果：`npm run typecheck` 通过；所有修改的 TSX 与浏览器脚本定向 ESLint 通过；上述 3 个视口浏览器验收全部通过，运行错误 `[]`，API 请求 `[]`。已人工查看桌面与移动截图。未执行全量生产构建，未声称生产 bundle 或真实移动设备性能已验收。
