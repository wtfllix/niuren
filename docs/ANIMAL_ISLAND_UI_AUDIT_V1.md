# 三千牛棚 · Animal Island UI 视觉体系接入审计 V1

审计日期：2026-11-02。结论基于当前工作区、官方 Skill、官方设计文档、源码与实际 npm 发布包；本轮没有实施视觉实验。

**最终推荐 C：以 Animal Island UI 的设计语言和必要源码为参考，保留现有业务组件，建立三千牛棚自己的材质与主题层。现阶段不建议把 3.0.0 作为主 UI 库，也不建议直接以“统一覆写 tokens”的方式铺开。**

它最值得采用的是主按钮的厚度与按压关系、主次控件的深度分级、暖色面层和装饰造型。它不是一个所有卡片都带立体光照的材质库：官方明确要求 Card 无阴影。实现还有主题硬编码、Next SSR、浮层主题继承及文档漂移问题。B（选择性引入）可作为后续验证分支，但需要先证明收益大于适配成本。

## 1. 范围、证据与 Skill 安装

### 1.1 固定审计基线

| 对象 | 本次基线 |
| --- | --- |
| 官方仓库 | [guokaigdg/animal-island-ui](https://github.com/guokaigdg/animal-island-ui) |
| 源码 SHA | [`02fa9da20534d303a4757563102229847e15b3c6`](https://github.com/guokaigdg/animal-island-ui/tree/02fa9da20534d303a4757563102229847e15b3c6)，GitHub 提交时间 2026-10-31 17:13:37 UTC |
| npm 实际发布包 | `animal-island-ui@3.0.0`；通过 npm 元数据与实际 tgz 内容双重核对 |
| 发布包 SHA-1 | `48819e80d6ec7d9cac5a2f24a8c1869b1fb66ada`，下载文件与 registry shasum 相同 |
| Skill | [官方 SKILL.md](https://github.com/guokaigdg/animal-island-ui/blob/02fa9da20534d303a4757563102229847e15b3c6/skills/animal-island-ui-style/SKILL.md)；隔离安装内容与审计源码中的 Skill 哈希一致 |
| 工作区基线 | 含此前 Design Lab V1/V2 的未提交修改；本轮保留，不回滚、不覆盖 |

当前环境没有 `skills` CLI，因此没有运行可能写入项目代理配置的 `skills add`。使用现有 [skill-installer](/home/lx/.codex/skills/.system/skill-installer/SKILL.md) 的 GitHub 安装脚本，显式指定 `--dest /tmp/animal-island-ui-audit/skills`，安装成功。该目录只用于本次阅读，不是全局自动注册的 Skill，不宣称下次会话会自动加载它。

官方源码副本、npm tgz 解包目录、元数据均在 `/tmp/animal-island-ui-audit/`。没有 `npm install animal-island-ui`，没有在业务项目或审计副本运行其 `prepare`、构建或安装脚本。源码副本只读研究。

### 1.2 阅读范围与事实等级

已阅读 Skill 完整入口、React/standalone 两种使用路径、组件 API 分类引用；重点逐项核对 Button、Card、Modal、Title、Tabs、Badge、Tag、Background、Drawer、Notification 的实现与样式。阅读设计系统入口、tokens、规则、CSS 变量模板、相关组件规范及构建契约。最终 API 以发布包的 `dist/types/` 和 `dist/es/` 为准，不按名称推断。

本文用以下含义区分证据：

- **确认**：文件、发布包或 registry 元数据可直接证明；不是浏览器测试结论。
- **推断**：由源码行为与本项目结构推导的冲突，尚未接入复现。
- **待验证**：需要后续隔离构建、浏览器、读屏或真实设备验证。

### 1.3 Skill 对现有项目的适用边界

适合作为 React 组件研究和视觉规范参考；不适合原样作为全站迁移指令。官方要求专属字体、专属图标、优先替换原生控件，且禁止用 `className/style` 改写组件的色彩、圆角、阴影。它还要求 Card 无阴影，Modal 使用有机外形。这些规则与三千牛棚保留原有业务、图标和自定义品牌材质的要求存在边界冲突。

本次用户授权的是审计与品牌适配研究，优先于 Skill 的默认生成规则；没有执行其中安装组件库或替换控件的步骤。**Skill 规范不是许可证限制**：MIT 允许依法复制和修改源码；但修改后应称三千牛棚衍生组件，不能声称完全遵循原库视觉契约。

## 2. 技术兼容性结论

**React 版本范围兼容，Next.js 接入需要包装和验证；SSR、主题定制与浮层行为不具备即插即用条件。**

| 项目 | 三千牛棚当前情况 | Animal Island UI 3.0.0 | 判断 |
| --- | --- | --- | --- |
| React | React / React DOM `19.2.8` | peers 均 `>=18.0.0` | 声明范围满足；不等于本项目 React 19 已验证 |
| Next | `16.3.1`，App Router | Vite 构建的 React 库，无 Next 专用入口 | 交互组件需本项目 Client wrapper |
| TypeScript | `5.9.3`，strict、bundler resolution、react-jsx | 自带 `.d.ts`；上游开发依赖 React 类型 18 | 基础可对接；React 19 类型与 ref/inert 等仍需隔离 typecheck |
| Node | 项目要求 >=22；当前运行环境 Node 24 | 包要求 >=18 | 无版本门槛冲突 |
| 样式 | Tailwind `4.3.3`、PostCSS，同步使用全局 CSS 与 CSS Modules | 已编译 Less Modules + 全局主题与字体 CSS | 消费发布包无需给本项目安装 Less |
| 运行时依赖 | 无 classnames/dayjs/naive-icons | deps：dayjs `^1.11.23`、naive-icons `^1.6.0`；peer：classnames `^2.5.1` | 正式采用会增加这三项及其维护面；本轮均未安装 |
| 客户端标记 | 交互组件显式 `"use client"` | 实际 ESM 文件中未发现 `use client` 指令 | 不应直接假定任意组件可从 Server Component 导入 |

版本与依赖依据：[发布元数据](https://registry.npmjs.org/animal-island-ui/3.0.0)、[上游 package.json](https://github.com/guokaigdg/animal-island-ui/blob/02fa9da20534d303a4757563102229847e15b3c6/package.json)。本项目依据 `package-lock.json`，不是 package.json 范围下限。

## 3. 三千牛棚现有前端审计

### 3.1 样式、字体与组件边界

- `app/layout.tsx` 是 Server Component，加载 `globals.css`、`account.css`，通过 `SiteShell` 组合 Header/Footer/装饰/音乐；页面数据仍在服务端读取，交互子树进入 Client Components。
- Tailwind v4 通过 `@import "tailwindcss"` 和 `@tailwindcss/postcss` 接入。未发现独立 Tailwind 配置或 shadcn `components.json`。主要业务样式仍是语义类名 CSS，并非一套 Tailwind UI 原语库。
- 主站基础字体为 `--font-sans-cn` 系统中文字体栈；部分标题使用楷体/宋体。通行证使用 `next/font/google` 的 Inter/Noto 字体；直播伴侣单独加载 Noto Sans SC 并做亮暗初始化；地图使用本地手写字体 `Niuzai Brush`。全局还包含 Studio 演示字体。
- 图标为 `lucide-react@1.41.0` 加 `components/icons.tsx`；普通动效主要是 CSS transition/keyframes 与局部原生浏览器逻辑。Three `0.187.0`、Matter `0.20.0` 用于特定功能，不是全站 UI 动画引擎。Rough.js `4.6.6` 目前用于实验装饰。未发现 Motion、Framer Motion、Radix、Swiper、Embla 的现有安装。
- 组件库空缺不等于功能空缺：已有按钮、弹窗、轮播、菜单与 Toast。可统一材质层；不宜重复开发它们已经实现的业务与状态管理。

### 3.2 当前组件复用与重复情况

| 类型 | 当前实现与复用 | 重复或特殊情况 |
| --- | --- | --- |
| Button | 原生 button、Next Link；`.primary-button`、`.nav-bubble`、`.home-checkin-pill` | 商城、账号、伴侣有各自按钮类，没有统一 Button React 原语；导航链接不能直接换成按钮 |
| Card | `PersonCard`、时间线 `.polaroid`、商品 button 卡片、通行证容器 | 容器与媒体/点击/权限状态混合，不能只按“都是 Card”替换 |
| Dialog / Modal | `AccountDialog` 被登录、地图位置、商城确认等复用 | 公告、荣誉库、头像裁剪各有原生 dialog；时间线另有 div portal + 自管焦点，存在多种基础实现 |
| Tabs | 伴侣榜单、商品分类/预览、荣誉筛选、账号导航自研 | 部分为 tablist，部分为 aria-pressed 按钮组，部分为页面导航；语义不同，不应统一换 Tabs |
| Select | 账号、地图使用原生 select | 移动系统选择器与 required 校验是已有能力；自绘 Select 不自动保留 |
| Input | 原生输入框、textarea，特定字段有 OTP/email/数字/裁剪行为 | 账号、管理、搜索各有样式；输入限制、自动填充和表单提交必须保留 |
| Badge / Tag | card-tags、状态胶囊、积分/身份标识；荣誉用 `AccountHonorIcon` | 荣誉勋章是原创美术和解锁模型，不等于 UI 库的计数 Badge |
| Tooltip | 多处原生 title，荣誉卡片旁有说明与进度 | 本次重点范围未发现统一 Tooltip 原语；不能把 hover 提示当移动端唯一说明 |
| Dropdown | `SiteNavigation` 自研，桌面 hover、移动点击、路径状态与社区入口联动 | 上游无通用 Dropdown/Menu 组件，Select 不等价 |
| Drawer | 导航窄屏面板、商城页面内切换等 | 本次重点范围未发现共用 Drawer 原语；页面切换不等于 portal 抽屉 |
| Carousel | `MomentReplay` 自研，含视频线路、缓冲/失败处理、可见性、减少动画 | 普通 Carousel 无法覆盖这些行为，保留核心 |
| Notification / Toast | `CompanionToastProvider/Queue` 与 `PointFeedback` 已共享队列 | 积分通知有 key 去重、优先级、展示后确认；地图等仍有局部状态提示，不能用全局弹通知替换 |

以上是重点页面范围的实现审计，不声称穷尽每个后台或独立小游戏的所有重复代码。

### 3.3 重点页面覆盖与风险

| 页面/功能 | 当前主要文件 | 样式来源 | 潜在改造风险与建议 |
| --- | --- | --- | --- |
| 首页 | `app/page.tsx`；`site-header`、`site-navigation`、`home-checkin-pill`、`moment-replay`、`timeline-explorer` | `app/globals.css` | 导航语义、当前路径、社区状态、签到请求、视频故障恢复与时间线坐标；先动展示按钮和容器，不换播放与签到逻辑 |
| 小牛书社区 | `deploy/community/brand/apply.mjs`、`mobile-layout.css`、各 Vue 注入组件；生成入口由 `scripts/prepare-community.mjs` 管理 | 独立 Vue/Vite/Pinia 应用及品牌注入样式 | React 库不能直接使用；共享语义 tokens/规则，再对 Vue 组件独立适配。不要新增第二份 React 运行时。保留原社区来源和许可 |
| 牛崽商城 | `/companion` 内 `companion-store.tsx`、`companion-product-image.tsx`、预览与确认层 | `app/companion/companion.css` | 目录状态、积分余额、购买/装备、重复提交、登录和素材角色；仅封装外观，不改交易状态机 |
| 直播伴侣 | `companion-experience`、`companion-profile`、`companion-danmu-section`、`companion-theme-scope` | `companion.css`，`--companion-*`，亮暗主题 | 密集弹幕、固定视口、滚动容器、会话与醒/睡状态；大尺寸控件会压缩信息。先验证密度和亮暗主题再推广 |
| 用户中心 | `account-controls`、`account-passport`、`account-avatar-editor` | 根布局 `account.css`；字体在通行证组件加载 | OTP、自动填充、居住许可编辑、裁剪、退出/删号等；保留表单与 dialog 行为，先统一外围按钮 |
| 荣誉勋章 | `account-honor-art`、`account-honor-library-dialog`，`lib/account-honors.ts` | `account.css`、原创图片/图标 | 解锁、进度、限定、排序和最多 8 槽；保留资源、模型与原生顶层 dialog，不用 Badge 代替勋章 |
| 牛崽地图 | `app/map/page.tsx`、`niuzai-map/map-experience`、`china-map`、`location-modal` | `app/map/map.css`、本地手写字体 | SVG 触摸命中区、文字标注、地区数据与首次资料弹窗优先级；仅调整工具与外围面板 |
| PUBG 地图/测距 | `pubg-tool.tsx`；测距为独立静态 Vue 产物 | `globals.css` / `scripts/pubg-rangefinder/src` | 百分比坐标、缩放、拖拽、独立构建；不为视觉工程改点位、坐标或换引擎 |
| 公告及弹窗 | `announcement-prompt`、`AccountDialog`、`timeline-event-modal`、`lib/modal-priority.ts` | `globals.css`、`account.css` | 原生 top layer 与普通 portal 不同；现有账号 > 地图 > 公告优先级、强制确认必须保留 |

社区生成目录 `.local/community/source/vue3-project` 当前不存在。本次依据受版本控制的维护文档、品牌注入脚本和 Vue 适配文件确认架构；**未运行生成脚本，未核实社区此刻实际安装的 Vue/第三方控件版本**。阶段三须补读其固定上游生成后的 package/lock 与具体组件。商城对应目前代码地图记载的公仔商店，不臆造独立商城路由。

## 4. Animal Island UI 的实际视觉能力

| 能力 | 源码确认的技术实现 | 对三千牛棚的意义 |
| --- | --- | --- |
| 游戏主按钮厚度 | 普通 primary 以硬底影表现 5px 厚度，hover 6px + 上移 1px，active 1px + 下移 2px；纯 CSS | 可直接借鉴三态之间的厚度关系，不需要 WebGL 或弹性库 |
| 主次光影规则 | primary 强实体；default 等较轻的暖色软影；Switch 主要为内阴影；Input shadow 默认关闭 | 适合建立分级，避免每个按钮/容器都很重；text/link 实现本身无影，文档概述不应代替具体样式 |
| Card | 默认奶油色块、20px 圆角、无 box-shadow；pattern 用双层 radial-gradient + 细边；hoverable 可上移 2px | 原生 Card 不是此前 V2 要求的四层实体材质，不应期待换库自动解决卡片质感 |
| 有机形态 | game Modal 用内联 SVG clipPath；Title 用分层 span、polygon、border 三角折边和小角度透视 | 可作为活动标题/短提示点缀，不能把所有业务弹窗改成大气泡 |
| 自然系配色 | Less 编译变量、部分运行时 `--animal-*`、组件固有色板并存 | 风格有参考价值，但不是完整可换肤系统 |
| Background | 点阵用 CSS gradients；sprinkles 为 data-URI SVG 平铺；部分场景为外部 SVG 资源 | 点阵方法可复用；岛屿场景/糖针不是三千牛棚品牌，默认不采用 |
| 动画 | 大多数为 CSS transform/opacity/transition；Drawer 的背景下沉由 JS 操作 body 子元素 | 控件动效轻量；页面级背景操作需要隔离，不能视为普通局部样式 |
| 标题/标签/徽标 | Title 双层/燕尾/折角，Tag 胶囊，Badge 计数角标与细描边 | 保留原有语义标题与原创勋章，装饰只做局部表达 |

相关实现：[Button](https://github.com/guokaigdg/animal-island-ui/blob/02fa9da20534d303a4757563102229847e15b3c6/src/components/Button/button.module.less)、[Card](https://github.com/guokaigdg/animal-island-ui/blob/02fa9da20534d303a4757563102229847e15b3c6/src/components/Card/card.module.less)、[Title](https://github.com/guokaigdg/animal-island-ui/blob/02fa9da20534d303a4757563102229847e15b3c6/src/components/Title/title.module.less)、[Background](https://github.com/guokaigdg/animal-island-ui/blob/02fa9da20534d303a4757563102229847e15b3c6/src/components/Background/Background.tsx)。

### 4.1 必须记录的文档漂移

| 内容 | Skill/设计文档描述 | 3.0.0 声明/实现确认 | 后果 |
| --- | --- | --- | --- |
| Modal 变体 | Skill 要求始终为 blob，简表未列 variant | 声明有 `variant: default/game`；实现默认 **game**，源码注释却写默认 default | 使用时显式指定 variant；不按简表或注释猜默认值 |
| Title | 引用称默认 layer，甚至描述 div 容器 | 实现默认 **ribbon**，根为 span；layer/tab 也存在 | 标题应显式选择变体，并由 h2/h3 承担语义 |
| Tabs | 引用宣称活动叶片与 leafAnimation | 声明已将 leafAnimation 标为弃用/无效；实现有 shadow（默认 true）与 aria-label | 不把“关闭叶片”当动效降级方案 |
| Button loading | 文档描述斜条纹 | 实际为 naive-icons DonutIcon 旋转与固定青色面层 | 测真实 loading 状态；主题与减少动画须补齐 |
| tokens | standalone CSS 模板使用短名 | npm 组件消费另一套完整 runtime 名称，部分颜色仍为 Less/字面量 | 不能复制模板就宣称主题已接通 |
| Notification 类型更新 | 文档示例通过 config.type 改变通知类型 | buildItem 最后用方法传入的 type 覆盖 config.type；open/info 不会因为 config.type 变为 success | 使用实际对应的 success/error 等方法，不复制该示例的类型更新写法 |
| 规范自身 | 设计规则前部概述与后续详细规则有差异 | Card 无影、Switch 无外影、Input 可选影等，以具体组件实现核对 | 升级时需要保留 API/视觉回归，而非只让 AI 读 README |

证据：[Modal 实现](https://github.com/guokaigdg/animal-island-ui/blob/02fa9da20534d303a4757563102229847e15b3c6/src/components/Modal/Modal.tsx)、[Title 实现](https://github.com/guokaigdg/animal-island-ui/blob/02fa9da20534d303a4757563102229847e15b3c6/src/components/Title/Title.tsx)、[Tabs 实现](https://github.com/guokaigdg/animal-island-ui/blob/02fa9da20534d303a4757563102229847e15b3c6/src/components/Tabs/Tabs.tsx)、[设计规则](https://github.com/guokaigdg/animal-island-ui/blob/02fa9da20534d303a4757563102229847e15b3c6/docs/design-system/design-rules.md)。这些差异也在实际 npm 类型和编译 JS 中核对。

## 5. 十类重点组件：API、主题与使用限制

以下“能使用”仅表示有对应 API，不代表已通过三千牛棚接入验收。支持 `className/style` 与官方允许任意改写视觉是两件事；不把哈希类名当稳定公共 API。

| 组件 | 实际 API 要点 | 自定义配色与局部覆盖 | 能否直接使用 / 建议 | 移动端与当前冲突 |
| --- | --- | --- | --- | --- |
| Button | type 为 primary/default/dashed/text/link；size；htmlType；danger/ghost/block/loading；继承原生按钮属性 | default/link 消费部分 runtime tokens；普通 primary 的面色/文字/硬影硬编码。技术上接收 className/style；无品牌 color prop | 原生演示可直接渲染；次级默认按钮可列 B 候选。品牌主按钮列 C，不能仅包装就承诺绿色厚按钮 | middle 45px、large 48px；small 32px 不满足本项目 44px 目标。无 Link/asChild；不替换导航锚点。loading 不能替代业务防重入锁 |
| Card | type default/dashed；color 固定枚举；pattern；hoverable 默认 false；继承 div 属性 | 普通面色和预设配色字面量；发布 Card CSS 无 `var()`。className/style 可传，但覆盖不等于官方主题接口 | 原生展示可直接用；品牌实体卡片列 C。外层装饰包装可保留组件本体，但业务图片/操作布局仍自管 | 容器自适应；固定 padding 会影响窄屏。hoverable 只给 div 外观，不自动获得链接、键盘点击语义 |
| Modal | open 必需；variant；width 默认 520；maskClosable；footer；onClose/onOk；typewriter 默认 true；maskStyle | 有 className、无通用 style/color/getContainer；面层/字体大多硬编码，mask 使用 token | 只在隔离演示用 B 包装，显式 typewriter=false、variant；现有业务弹窗 D | max-width 有限宽，但 game padding 大；长表单/软键盘待测。open=true 服务端 render 会访问 body；原生 dialog 顶层、弹窗队列与滚动锁不兼容风险 |
| Title | children 必需；size；固定 color；variant ribbon/layer/tab，实际默认 ribbon | 内部 `--rf/--rb/--rk/--rt` 在内层重新声明，外包装传同名变量不会自然覆盖；颜色枚举非任意品牌色 | 原生演示可用；品牌标题 C 或保留原 h2，仅加受控装饰 | 根为 span，无 heading level API；需真实 h2/h3 包裹。多处 nowrap，长中文/大字号窄屏待测；装饰不应全站泛用 |
| Tabs | items 为 key/label/children；受控 activeKey 或默认值；onChange；shadow 默认 true；leafAnimation 已无效 | 容器/活动色大量使用编译常量或字面量；className/style 主要适合布局，不能完成全主题 | 新的轻业务分组可列 B/C 候选；现有榜单与分类先 D | 有 tablist、方向键/Home/End、useId；只渲染当前 panel，切换会卸载内容，可能丢失表单/播放状态。标签行窄屏溢出待测 |
| Badge | count 接收 ReactNode；overflowCount、showZero、dot、size small/medium、固定 color、children | 色板固定；边环/软影有 token。继承 span 属性，可带 className/style；不是任意颜色 API | 非业务耦合计数可列 A 候选，限定已验收色板；精确品牌计数 C。荣誉勋章 D | 字号 9/10px，不适合正文；无内置 live announcement。角标与容器 overflow、长中文需测 |
| Tag | size small/medium/large；variant solid/outlined/dashed/soft（默认 soft）；color；closable/onClose/onClick/disabled | 色板写死；有 className/style，无任意 color 值 | 默认中性只读标签可列 A 候选；品牌语义 Tag 建议 C；筛选交互需语义包装 | 高度 24/32/40，关闭键 16px。onClick 是 span role=button，不是表单控件；没有通用 aria 属性透传。触摸删除区需扩大 |
| Background | type 枚举；继承 div 属性，支持 children/style/className | 图案颜色写死；场景背景由内部资源 URL 注入；无 density/品牌色 tokens API | 默认图案可隔离演示；三千牛棚纸纹/点阵列 C，不用场景插画 | 可自适应；静态背景开销取决于面积。导入组件含场景资源依赖，不应假设选 dots 就保证不带场景资源 |
| Drawer | open、placement 四方向、width/height、pushBackground 默认 true、footer/onClose、maskStyle | className；无 getContainer；面层与字体编译常量；默认 body portal | 本次不推荐替换业务，D；新需求再 B 包装且关闭 pushBackground | 即使 open=false，render 最后仍访问 body：需要挂载后渲染或 client-only 动态加载；关闭态仍渲染 children。inert 用空字符串传递，React 19 行为待测；会写 body 子元素样式 |
| Notification | **命令式对象**，不是 JSX；open/success/info/warning/error/destroy；message、description、position、duration 秒、key、icon、btn 等 | 提供 className/style/icon/closeIcon；无容器注入；内部颜色大多字面量；不适合靠局部 tokens 接通 | 原生演示可调用；现有积分和伴侣 Toast D，借鉴外观 C | 首次调用创建独立 React root 于 body，脱离现有 Provider/主题作用域；不会自动复用现有优先级、奖励确认、去重语义。关闭键 22px，刘海安全区与读屏播报待补 |

API 核对来源：发布包 `dist/types/components/*/*.d.ts`；源代码同名组件目录。重点补充：[Notification store 与 portal](https://github.com/guokaigdg/animal-island-ui/blob/02fa9da20534d303a4757563102229847e15b3c6/src/components/Notification/NotificationPortal.tsx)、[Drawer](https://github.com/guokaigdg/animal-island-ui/blob/02fa9da20534d303a4757563102229847e15b3c6/src/components/Drawer/Drawer.tsx)、[Tag](https://github.com/guokaigdg/animal-island-ui/blob/02fa9da20534d303a4757563102229847e15b3c6/src/components/Tag/Tag.tsx)、[Badge](https://github.com/guokaigdg/animal-island-ui/blob/02fa9da20534d303a4757563102229847e15b3c6/src/components/Badge/Badge.tsx)。

Select 补充：受控 options/value/onChange，option 的键为 key；不是原生 change event；不支持 multiple、name/required 的完整原生表单契约，也没有 className/style 公共入口。Tooltip 有 hover/focus/click 与 12 方位，但不是通用受控 popover，没有容器 API；实际为原位 DOM，会被 overflow 裁剪。Input 没有 forwardRef，替换需要原生 ref 的字段不能直接假定成立。依据：[Select](https://github.com/guokaigdg/animal-island-ui/blob/02fa9da20534d303a4757563102229847e15b3c6/src/components/Select/Select.tsx)、[Tooltip](https://github.com/guokaigdg/animal-island-ui/blob/02fa9da20534d303a4757563102229847e15b3c6/src/components/Tooltip/Tooltip.tsx)、[Input](https://github.com/guokaigdg/animal-island-ui/blob/02fa9da20534d303a4757563102229847e15b3c6/src/components/Input/Input.tsx)。

## 6. 依赖、样式隔离、SSR 与行为风险

### 6.1 已确认的 CSS 行为

1. `animal-island-ui/style` 指向 `dist/index.css`，包含字体、`:root` tokens、Reset 和汇总组件样式。**不是只包含本次 import 的组件 CSS。** 仅在子页面 import 不等于 CSS 被限制在子页面选择器内。
2. Reset 只有全元素/伪元素 box-sizing 与 `[class^='animal-']` 的字体、颜色、抗锯齿；没有全局 body 字体替换，也没有裸 button/h1/input 的整套重置。本项目已有 border-box，不能夸大为必然破坏全站。
3. 组件主体使用哈希 CSS Modules，直接类名冲突较低；但存在 `animal-cursor` 全局类与 keyframes、全局 `@font-face`、`:root --animal-*`。当前项目未发现既有同前缀 tokens。前缀隔离不等于 portal 和 body 操作隔离。
4. 全局导入不会自动替换本项目全部字体；库组件会主动使用 Nunito/Noto。Modal/Drawer/Select 等内部还有写死的 font-family；现有 next/font 字体可能产生重复下载或视觉混排，确切网络量待测。
5. 编译主题里 `--animal-font-family` 带 `!important`；子作用域可以重新声明变量，不必因此遍地写 important。但组件里编译后的 font-family/颜色不读取该变量时，改变量没有效果。
6. `[class^='animal-']` 是 class 属性开头匹配，不是精确匹配全部组件类名；后续包装不应依赖类名排列来获得主题。组件的具体 class 和继承关系仍须检查。

来源：[Reset](https://github.com/guokaigdg/animal-island-ui/blob/02fa9da20534d303a4757563102229847e15b3c6/src/styles/reset.less)、[主题](https://github.com/guokaigdg/animal-island-ui/blob/02fa9da20534d303a4757563102229847e15b3c6/src/styles/themes/default.less)、[字体](https://github.com/guokaigdg/animal-island-ui/blob/02fa9da20534d303a4757563102229847e15b3c6/src/styles/fonts.less)、[构建契约](https://github.com/guokaigdg/animal-island-ui/blob/02fa9da20534d303a4757563102229847e15b3c6/docs/development/build-and-release.md)。

### 6.2 SSR 与 Hydration：必须分组件判断

- **确认**：发布 ESM 无 `use client`。有 hooks 的组件需要本项目显式 Client wrapper，不把根 layout 改为 Client。
- **确认**：`"use client"` 不表示首次访问不执行服务端预渲染。本地 Next 文档明确这一点。
- **确认**：Drawer 无条件调用 `createPortal(..., document.body)`；closed 也会执行。因此仅包一层 `use client` 不足以解决 SSR，必须 mount 后才渲染，或在 Client Component 内使用 `dynamic(..., { ssr:false })`。
- **确认**：Modal 在 open=false 时先返回 null；open=true 会访问 body。因此初始关闭比初始打开安全，但仍要处理后续浮层生命周期，不把所有 Modal 一概称为 SSR-safe。
- **确认**：Notification 的命令入口先检查 document，服务端调用为空操作；应仅在客户端事件/effect 中触发。它创建独立 root，不继承伴侣 ThemeContext/ToastProvider。
- **待验证**：useId 在相同树结构下可提供稳定关联，但多个 roots、并发渲染、StrictMode 与快速路由切换尚未在本项目验证。Modal 的 clipPath ID 固定，多个实例重复 ID 需检查。
- **待验证**：Drawer 的 `inert: ''` 与 React 19、焦点陷阱筛选隐藏元素的方式、DOM 被 body transform 后的 fixed 定位均需实际复现。

Next 依据为本机 `node_modules/next/dist/docs/01-app/01-getting-started/05-server-and-client-components.md` 和 `02-guides/lazy-loading.md`；本轮没有创建这些 wrappers 或运行接入测试。

### 6.3 浮层、主题与业务契约

| 已确认行为 | 对本项目的影响（推断 / 待验证） |
| --- | --- |
| Modal/Drawer 均 portal 到 body，API 无 getContainer | 包在实验页主题 div 内也不能自然继承 div 的变量；浮层需要独立文档主题，或衍生实现提供容器 |
| Notification 单独 React root，固定 z-index 2000 | 与原生 dialog 的浏览器 top layer 不同；即使 z-index 更大也不保证能覆盖 dialog。现有通知确认时机不可丢失 |
| Modal/Drawer 用 body.style.overflow，关闭时清为空值 | 没有保留原值/锁计数，嵌套已有弹窗可能提前释放滚动；原生 dialog 的焦点机制与手动 trap 也可能竞争 |
| Drawer 默认对 body 的非 fixed 子元素 scale(.94)、改圆角、overflow | 会改变页面根节点、fixed 后代的包含块和视觉定位；不适合默认作用在全站或地图工具上。初次试验设 pushBackground=false |
| Modal/Drawer 内包 Cursor，默认强制鼠标样式 | 后代 cursor 有 important，会覆盖 text/not-allowed 等鼠标语义；包装 props 没有关闭该内部 Cursor 的选项 |
| Modal 默认 Typewriter 使用 setInterval，组件未检测系统减少动画 | CSS 禁止缩放不等于停止打字机；业务内容显式 typewriter=false |
| 库未接入 `useModalPriority` / `CompanionToastQueue` | 强制公告、账号弹窗、地图完善资料和积分确认不能直接替换 |

### 6.4 动画与可访问性

确认已有可取之处：Button 原生语义与 focus-visible；Tabs/Select 的 ARIA 与方向键；Modal/Drawer 有 trap/restore；多处采用 transform/opacity；Drawer 已去掉全屏 blur，并在减少动画时关闭背景 push。

但不能据此声称整库无障碍或减少动画已覆盖：

- 发布 Button/Card/Tabs/Tag/Title 对应 CSS 未发现减少动画媒体规则；Button 的 loading 旋转会持续，Title layer/tab 有 hover scale。需要组件级验证与补充，而不是一个全局 duration 变量就解决所有动画。
- Notification View 无通用 status/alert live region；API 没有任意 aria 属性透传。现有 PointFeedback 的播报语义需保留。
- Button small 32px、Tag 关闭键 16px、Notification 关闭键 22px、Drawer 关闭键 32px，低于本项目期望的 44px 点击区域；只读徽标自身小不等于点击目标违规。
- 源码色值计算发现：白字 `#82d5bb` 约 1.72:1、白字 `#f7cd67` 约 1.51:1、Tabs `#fff9e3` 对 `#0cc0b5` 约 2.16:1。以上为静态色值对比度计算，不是浏览器渲染测试，也不代表每个变体都失败。相关 Card/Tag/Badge 固定色板与 Tabs 文本需要重新审视。
- Badge 不是荣誉展示；Title 不是语义 heading；Card hoverable 不是可访问按钮。这些语义必须由业务 wrapper 保证。
- Tooltip 默认 hover 不适合触摸专用流程；下拉清除键仅 hover 出现，移动发现性待验证。关闭动作、ESC、软键盘、200% 缩放、长中文和安全区均列为后续门禁。

对比度输入依据为对应 [Tag 样式](https://github.com/guokaigdg/animal-island-ui/blob/02fa9da20534d303a4757563102229847e15b3c6/src/components/Tag/tag.module.less)、Card、Badge 和 Tabs 源码。不能把上游有 a11y 测试文件当作本项目测试已通过。

## 7. 性能、许可与维护成本

### 7.1 实际发布文件测量

以下直接测量下载的 3.0.0 发布包；单位为字节，不是 Next 生产构建的最终网络增量。

| 项目 | 测量值 | 解释 |
| --- | ---: | --- |
| tgz 下载文件 | 3,896,594 B | 完整 npm 压缩包，不能当页面 JS |
| registry 解包大小 | 4,904,253 B | 含 ES/CJS、类型、资源等 |
| `dist/index.css` | 146,731 B | 汇总样式入口 |
| 同文件 gzip | 27,628 B | Python gzip 测量，不含字体请求 |
| `dist/es` 全部 JS | 351,775 B / 128 文件 | 含保留模块与打包进来的依赖；不是使用一个 Button 的包量 |
| woff2 | 9 个 / 3,563,300 B | 其中中文 400/500/700 每个约 1.14–1.17 MB；实际请求取决于字符/字重/字体使用 |
| SVG/PNG/WebP 资源 | 4 个 / 315,629 B | 可能随组件依赖被带入，是否进入目标构建需测 |

Tree Shaking：ES/CJS 都 preserveModules，包声明 sideEffects=false；源码有按组件拆 CSS、回注 import 与汇总 CSS 的构建插件。**JS 可摇树不表示显式导入的全量 style 自动变小。** 另外 sideEffects=false 对 CSS 副作用保留是否正确、全量入口与组件自动 CSS 是否重复、Webpack/Turbopack 最终保留哪些模块，必须用后续生产构建证明。不能为省 CSS 绕过官方入口、偷偷 deep import。

依赖 classnames 约 23.6KB、naive-icons 1.6.0 约 1.06MB、dayjs 1.11.23 约 682KB 是 registry 解包大小，不是页面负载；发布 ESM 中部分图标/dayjs 已内嵌，宿主另装后的去重情况待测。库本身无需 Motion/WebGL。依据：[Vite 构建配置](https://github.com/guokaigdg/animal-island-ui/blob/02fa9da20534d303a4757563102229847e15b3c6/vite.config.ts) 与实际发布包。

### 7.2 许可

- 库源码为 [MIT](https://github.com/guokaigdg/animal-island-ui/blob/02fa9da20534d303a4757563102229847e15b3c6/LICENSE)，版权为 2026 guokaigdg。若选 C 复制/修改具体代码，保留对应版权与完整许可，登记上游 SHA、文件路径、修改说明与归属。
- naive-icons、dayjs、classnames 的 registry license 均为 MIT；本轮未安装。图标功能与已有 lucide 重叠，是否值得增加一套图标应单独判断。
- **字体不应一概按 MIT 处理**：Nunito 与 Noto Sans SC 上游为 SIL OFL 1.1。[Nunito OFL](https://raw.githubusercontent.com/google/fonts/main/ofl/nunito/OFL.txt)、[Noto Sans SC OFL](https://raw.githubusercontent.com/google/fonts/main/ofl/notosanssc/OFL.txt)。发布包文件名检索只找到顶层 MIT LICENSE，未找到单独 OFL 文本；是否在字体内部携带可查看的完整声明未验证，不能据此直接断言上游违规。若未来分发这些字体，应核实并保留相应声明；推荐复用本项目现有字体加载链，避免复制大字体包。
- 小牛书属于独立社区项目，仓库维护文档记载其原 AGPL 来源与源码分发要求；视觉改造继续保留这些文件，不把 UI 库 MIT 误当成社区整体许可证替换。

### 7.3 维护成本

3.0.0 changelog 日期为 2026-11-01，当前审计距离该版本发布很近。已有文档/实现漂移与部分 tokens 未落地，说明不能仅依赖 Skill 自动生成来维护。若采用 npm 库，需锁精确版本、升级审查 d.ts/CSS/portal 行为、保存视觉基线；若选 C，需控制衍生代码数量，避免复制整库再自行维护一套 fork。

## 8. 组件映射与采用策略

A = 直接采用候选（仍须隔离验收）；B = 保留上游实现的包装；C = 参考/必要时带许可移植；D = 保留当前实现。优先级 P0 是验证阻塞项，P1 是验证通过后最先考虑的视觉落点，P2/P3 为后续。

| 当前组件 | 当前实现 | Animal Island UI 对应组件 | 采用策略 | 风险 | 优先级 |
| --- | --- | --- | --- | --- | --- |
| 首页主 CTA / 签到外观 | 原生 button 与 CSS，签到有防重入与奖励 | Button primary | **C**，复用现有业务，移植 5/6/1px 三态思想并参数化 | 硬编码主题、loading、减少动画 | P0 验证 / P1 外观 |
| 普通取消/次级按钮 | 原生 button 多类样式 | Button default/text | **B 候选**，仅在原生事件契约一致且确有收益时 | tokens 覆盖不完整、图标/字体依赖 | P2 |
| 导航胶囊/下拉 | Next Link + 自研菜单 | Button / 无通用 Dropdown | **D 行为 + C 外观** | 锚点语义、路由、社区状态、移动菜单 | P1 |
| 人物/首页媒体卡片 | PersonCard / MomentReplay / polaroid | Card / Image | **C 外观 + D 业务** | 原生 Card 无实体材质；媒体线路与焦点 | P1 |
| 非业务计数角标 | 普通 span / 状态胶囊 | Badge | **A 候选**，只用通过对比度验收的固定色板 | 字号、配色、overflow，收益有限 | P2 |
| 普通只读中性标签 | card-tags span | Tag | **A 候选**，仅合适的只读变体；精确品牌标签 C | 固定色板，不能泛用浅底白字 | P2 |
| 活动小标题 | 原有 h2/h3 + 装饰 | Title | **C**，保留语义标题，按需参考 layer/ribbon | 大字号 nowrap、内部变量不易覆写、过于儿童化 | P2 |
| 榜单/商品分类/荣誉筛选 | 各自受控状态与按钮组 | Tabs | **D**；新增简单 tabs 可 B 验证 | panel 卸载、aria-pressed 与 tabs 语义差异 | P2 |
| 原生输入框 | email/OTP/search/textarea | Input / Form | **D**；新非关键字段才 B 验证 | 自动填充、ref、原生校验和清除事件 | P2 |
| 账号/地图 select | 原生 select | Select | **D** | 系统移动选择器、required/name、事件签名 | P3 |
| 原生 title 提示 | 原生 title / 局部说明 | Tooltip | **B 候选**，只补真正需要的说明 | hover-only、裁剪、无公共颜色/容器入口 | P2 |
| 登录/确认/公告/荣誉弹窗 | AccountDialog、原生 dialog、优先级队列 | Modal | **D 行为 + C 外观** | top layer、强制确认、滚动锁/焦点、SSR | P0 验证 / P3 |
| 导航窄屏面板/未来抽屉 | 自研菜单，商城为页内切换 | Drawer | **D**；真新增抽屉再 B 验证 | SSR、inert、body push、挂载后请求 | P0 验证 / P3 |
| 视频轮播 | MomentReplay | Carousel | **D** | 不具备现有线路切换/视频管理 | P3 |
| 积分与伴侣反馈 | CompanionToastQueue + PointFeedback | Notification | **D 行为 + C 外观** | 去重/优先级/确认时机/Context | P0 验证 / P2 |
| 商城商品容器 | ProductImage / 原生 button | Card / Image | **C 外观 + D 交易** | 购买与装备状态、素材比例、亮暗主题 | P2 |
| 荣誉勋章与通行证 | 原创资源、展示槽、解锁状态 | Badge / Avatar 不等价 | **D** | 丢失品牌与业务含义 | P3 |
| 页面纸纹/点阵 | globals、map.css、局部 CSS | Background | **C** | 大面积图案、上游场景插画、字面量配色 | P1 |
| 小牛书所有交互原语 | Vue 组件与注入模板 | React 同名组件不兼容 | **D 交互 + C 共享规则** | 技术栈、独立构建、许可与源码分发 | P2 独立轨道 |

不是为每一类强行分配生产采用项。A/B 是小范围候选，不改变总体推荐 C：核心视觉收益集中在 C，关键业务集中在 D；当前没有足够理由增加整库成为默认依赖。

## 9. 三千牛棚专属主题建议

### 9.1 保留现有颜色事实，再建立语义别名

主站 `globals.css` 后定义的品牌变量会覆盖文件开头旧值，审计采用后定义的有效值：

| 角色 | 现有来源 | 建议语义用途 |
| --- | --- | --- |
| 奶油页面 | `--paper: #fff1d7` | 页面底色 |
| 奶油容器 | `--paper-light: #fffaf0` | 控件/容器的受光面 |
| 浅米金暗部 | `--paper-deep: #f2d7ab` | 边缘、厚度、轻分隔；不作正文 |
| 深蓝灰文字 | `--ink: #27334a` | 主要文字和高对比标签 |
| 次级文字 | `--ink-soft: #626779` | 日期和辅助说明 |
| 品牌绿 | `--forest: #3f746c` | 主交互绿色、次级轮廓 |
| 现有更深强调 | `--forest-dark: #273b48` | 现有偏蓝灰的深强调；不能因变量名称而把它描述为纯森林绿 |
| 深森林绿候选 | 伴侣亮色主题 `--companion-accent: #315e4b` | 若主站要更深绿，优先复用此既有色并统一命名；不在暗色主题盲用相同变量，因为其值会改变 |
| 浅鼠尾草候选 | 伴侣 `--companion-login-bg` / `--companion-selected` 现有亮暗分支 | 次级组件浅绿层，保持宿主主题语义，避免硬取暗色值 |
| 暖金重点 | `--brass: #f4ad43`、`--brass-light: #ffd472` | 签到/荣誉重点面色，配深色字 |
| 珊瑚强调 | `--stamp: #ec655d` | 现有强调和局部提醒；不全面改成薄荷色 |

未来增加的是语义别名与材质参数（如 action/surface/text/edge/depth/contact/ambient），不是重新发明一套色板。地图和伴侣已有独立主题，接入时做映射，不直接把 root 变量强塞进所有工具页。

### 9.2 可行的 tokens 映射与边界

后续隔离样例可在主题作用域中映射 `--animal-primary-color → --forest`、`--animal-text-color → --ink`、`--animal-text-color-secondary → --ink-soft`、`--animal-bg-color → --paper-light`、`--animal-bg-color-secondary → --paper`、边缘映射纸张暗部，并明确 hover/active 的现有色值来源。

**这只对实际读取 runtime variables 的组件属性生效。** 普通 primary、Card、Tabs 活动态、Modal/Drawer 面层等仍需上游补 tokens 或选择 C。不能声称给 `--animal-primary`（standalone 短名）赋值就能改变所有组件。根主题也没有发布 `--animal-bg-color-content` 或 `--animal-shadow-btn` 等想当然的变量。

建议的优先次序：

1. 使用已有公共 tokens 与 props，保持真实类型约束。
2. 保留上游组件作为不改色的对照样例；品牌样例用项目语义 tokens 的衍生组件。
3. 真正需要复用上游行为时，优先推动上游补受支持 tokens/container API；再考虑最小量带许可源码移植。
4. 不依赖 `animal-*-hash`、后代属性匹配或大量 important 长期改皮肤；那会把一次主题工程变成逐版本修补。

### 9.3 视觉规则

- 强实体厚度集中在主操作（建议 3–5px 可配置）；次级操作用浅接触影，文字入口不强制变实体按钮。
- 容器层级优先由面色、边缘、内外光照建立；不是每一张卡都有同样强的硬影。业务信息卡的实体材质属于三千牛棚定制，不假称原生 Animal Card 的能力。
- 控件使用一致柔和方向光；插画继续使用官方牛崽与现有手绘资源。手绘叶片/曲线只做留白处点缀，UI 图标与插画装饰分开管理。
- 不引入上游岛屿场景、糖针、默认 Cursor 或新的吉祥物。不为了 Skill 的图标偏好替换全部 lucide 图标。
- 动效取约 180–240ms，按压即时可读；系统减少动画时保留材质，移除位移、缩放、持续旋转及打字机。
- 对密集工具保持原有信息密度；不要把伴侣和管理界面一律改成大字号游戏菜单。

## 10. 下一阶段 `/design-lab` 隔离验证方案（本轮未实施）

### 10.1 隔离方式

优先建立**独立依赖目录、独立预览文档**，让 `/design-lab` 仅作为对比宿主；原生库样例放在 iframe 或独立预览标签页。先在独立目录安装精确 3.0.0，明确不共享业务包管理根，也不把它的 CSS 引入正式 root layout。

理由：iframe 独立文档同时隔离全量 CSS、字体、body portal、Drawer body push 与 Notification root。普通主题 div 或 CSS Module 包装不能做到这一点。未来若同源嵌入，需明确资源路径与 CSP 的 frame-src；若跨本地端口则需仅开发环境放行。当前未修改 CSP、路由或安装依赖。

同 Next 文档内的测试只能作为第二步，专门验证真实共存；不能把 route import 当作完整隔离，也不能把只看 iframe 的结果当作 Next SSR 已通过。

### 10.2 对比内容

| 组 | 现有实现 | 原生 3.0.0 样例 | 三千牛棚定制样例 |
| --- | --- | --- | --- |
| Button | 现有 primary / 签到模拟按钮 | default、primary、loading、disabled、focus | 品牌绿/暖金，显式标注 token 包装还是源码衍生 |
| Card | 现有 PersonCard / Design Lab 卡片 | default、dashed、pattern、hoverable | 保留相同内容和完整官方牛崽图的品牌材质卡 |
| Title/Badge/Tag | 现有语义标题/状态标签 | 所有计划使用的变体和颜色 | 品牌映射、长中文、计数上限、可读性 |
| Modal | 当前 AccountDialog 的纯模拟样例 | 显式 variant、typewriter=false | 宿主主题与同一段长内容，不连登录/支付/公告 API |
| Notification | 当前队列模拟反馈 | 命令式四状态、关闭、更新同 key | 保持现有队列协议的品牌反馈样例 |
| 组合卡 | 现有“牛崽的午后放映室” | 原生 Card + Button + Tag | 同图片、同文案、同尺寸，验证是否真有更好的静态材质 |

C 策略下的定制样例不应伪装成“上游 props 直接支持”；对照要把 API、来源与偏离规范点写明。完整示例中仍不修改牛崽图片、不引入真实签到/购买请求。

### 10.3 验收门禁与待验证指标

1. **主题真实性**：确认每个计划映射的 token 实际生效，列出无法映射的硬编码；达不到目标则停止 B 路线，不堆 important。
2. **Next 兼容性**：精确版本类型检查、Webpack/Turbopack 各一次隔离生产/开发检查；首屏服务端渲染、初始开/关浮层、硬刷新、StrictMode、导航回退与 Hydration 日志。
3. **全局污染**：进入/离开实验页后的首页字体、按钮、输入框、body overflow、背景和焦点状态不漂移；字体与资源请求路径正常。
4. **浮层行为**：与原生 dialog 同时存在的层级、焦点循环/恢复、ESC、强制确认、滚动锁、Notification 作用域、Drawer pushBackground=false 与 true 的差异。
5. **响应式/可访问性**：1440、820、390、320px；200% 缩放、软键盘/长内容、触摸、44px 目标、色彩对比、键盘、读屏与刘海安全区。实体 iOS/Android、Safari/Firefox 均为待验证。
6. **动效降级**：系统偏好与手动开关，loading/typewriter/hover/press/enter/exit 全覆盖；无动画静态卡片仍达到目标。
7. **性能**：生产构建对比单 Button、Button+Card、全部目标组件三组；分别记录客户端 JS/CSS gzip/Brotli、首次字体请求数/字节、LCP/CLS、打开浮层耗时、主线程长任务与后台定时器。此处不编造阈值已达成或现有基准。
8. **业务隔离**：所有样例模拟数据，捕获请求证明不调用签到、购买、认证或积分确认 API；失败状态也不得触发真实操作。

本轮没有运行这些接入测试，**此前 Design Lab V1/V2 的截图和检查结果不能证明 Animal Island UI 已兼容**。

## 11. 分阶段路线与决策条件

| 阶段 | 工作内容 | 进入下一阶段的条件 |
| --- | --- | --- |
| 1. 隔离验证 | 按第 10 节比较原生、品牌衍生、现有组件；验证 tokens/SSR/体积/浮层 | 人工认可静态质感与移动可读性；风险可控；确定 C 为主或局部 B 的具体清单 |
| 2. 首页展示控件 | 导航/CTA 的材质、非业务卡片外壳，建立少量三千牛棚语义 tokens 与共享展示组件 | 不改变链接、签到、媒体线路、登录触发；关键 UI 回归通过，每个落点可独立回退 |
| 3a. 商城与用户中心 | 先商品展示/外围按钮，再编辑表单外观；保留购买、装备、OTP、荣誉模型和 dialog | 交易状态、余额/积分通知、表单/键盘、亮暗主题与通行证导出无回归 |
| 3b. 社区独立轨道 | 阅读生成 Vue 源码与 lock，映射共用语义 tokens；逐个 Vue 外观适配 | 不混入 React；确认构建、源码分发及旧内容兼容。不能仅随主站 CSS 发布 |
| 4. 伴侣及其他工具 | 伴侣密集 UI、地图外围、其他功能逐模块推广；清理已无引用的重复材质 | 独立密度、数据可视化、坐标/触摸、通知层级均验证，才讨论全站统一 |

把“社区”从主站页面替换序列中拆出，是技术栈事实决定的调整。把账号关键弹窗、原生选择器与媒体轮播放到后面，是为了保留已有成熟行为；不是让视觉工程重建业务系统。

## 12. 最终选择与本轮交付状态

**选 C。** 依据是核心目标需要精确品牌主按钮和实体材质卡片，而 3.0.0 对这两项的 runtime 主题支持不足，Card 的官方规范又主动采用无影设计；再加上体量主要受字体与全量 CSS 影响、现有浮层与通知契约已经成熟、社区为 Vue，引入整库的维护成本目前大于替换收益。

- 不选 A：React peer 满足不等于 Next/主题/业务全面兼容，不具备主组件库接管条件。
- 暂不把 B 作为主路线：可保留少量中性只读组件和次级按钮的采用候选，但不能用它解释品牌主视觉已经可 token 化。若后续上游补齐主题/容器 API，且隔离构建证明负载合理，可重新评估 B。
- C 的范围必须克制：优先复用现有行为，只移植明确优于现状的材质/动效实现；登记许可与来源，不复制整套模板或42个组件。

本轮新增文件仅本报告。没有修改正式页面、现有组件、实验页、业务 API、数据库、依赖或 lockfile；必要 Skill 安装与上游副本位于 `/tmp`。没有提交 commit，没有部署。现有 Design Lab 等未提交改动保留。等待人工确认后再开展第 1 阶段视觉实验。
