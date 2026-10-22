# Site Architecture Analysis

> 2026-09-07 功能更新：精选后台已新增日期查询及分时热门。按北京时间已结束的十分钟时段逐段采集 Top 50，保留精选状态、支持停止与分页；分时快照使用 `012-danmu-hot-windows.sql`。计数下界、峰值合并、失败处理与验证见 [弹幕精选统计](docs/DANMU_CURATION.md)。以下原始扫描基线与模板化计划保留其分析时状态。

> 分析日期：2026-09-05。范围：当前工作区的应用源码、内容、静态资源清单、API、数据库迁移、测试、构建和部署配置。
> **Current Architecture 是已经存在的实现；Target Architecture 是建议，尚未实现。** 本轮只新增此文档，不修改网站代码、数据、样式、URL 或部署状态。
> 目标：未来主要替换 site config、content、assets 和 theme，就能复用同一套页面结构、交互和响应式能力。优先建设“单站可配置模板”，暂不建设运行时多租户平台。

## 1. Project Overview

### Current Architecture

这是一个以人物档案、行程回顾和直播社区互动为核心的全栈网站，不是单纯的静态展示页。已有较好的业务数据抽离，但站点品牌、视觉和一部分模块规则仍与实现耦合。

| 项目 | 当前实现 |
| --- | --- |
| 技术栈 | Next.js App Router、React、TypeScript strict、Zod、PostgreSQL `pg`、`jose`、`qrcode` |
| 本地已安装版本 | Next.js 16.3.1、React 19.2.8、TypeScript 5.9.3、Tailwind CSS 4.3.3、Zod 4.4.3、Vitest 4.1.11；来自本地 `node_modules/*/package.json`，不是 package.json 中的版本范围 |
| 入口 | `app/layout.tsx` 根布局；`app/page.tsx` 首页；无 `src/` 目录，`@/*` 指向项目根目录 |
| 路由 | 20 个 `page.tsx`，其中 12 个公开页面路由定义、8 个管理页面；人物动态路由当前对应 5 个档案 |
| 服务端入口 | 31 个 `route.ts`，其中 30 个 API、1 个 `/health`；另有 sitemap、robots、OG 图和 icon 特殊入口 |
| 样式 | `app/globals.css`，2883 行；引入 Tailwind，但主要视觉由手写全局 class、CSS Variables、媒体查询、SVG、内联样式实现 |
| 内容 | 8 个 JSON；`lib` 中加载、Zod 校验、检查本地文件、排序、关联视频，部分类型由 schema 推导 |
| 交互 | 客户端组件负责导航菜单、搜索、轮播、音频、弹窗、评分、留言、排序、分享、游戏、弹幕轮询 |
| 持久化 | 编辑内容写入本地 JSON/素材；评分、访客、留言、便利贴、热榜写 PostgreSQL；榜单排序和媒体偏好在浏览器存储 |
| 外部能力 | Bilibili 导入、虎牙弹幕监听器 API、媒体备用域名、Cloudflare Analytics/Access |
| 发布 | Next standalone、Docker、Compose、Nginx、GitHub Actions/GHCR；音频独立同步并只读挂载 |

当前数据规模：5 位人物、9 个行程、42 条视频、1 个榜单/10 个候选项、6 个首页片段、54 首音乐。`danmaku.json` 有 8 条静态弹幕，但当前首页不使用独立 `DanmakuWall`。

### 数据流与边界

```text
content/*.json
  → lib 中的 parse/schema、文件验证、ID 关联与排序
  → App Router 服务端页面
  → 服务端展示组件 / 接收可序列化 props 的客户端交互组件

访客交互 → app/api/v1 → lib/*-server.ts → PostgreSQL
弹幕面板 → app/api/v1/danmu → lib/danmu/client.ts → 外部监听器
本地内容管理 → app/api/manage → 校验与本地文件写入 → 重建发布
线上审核 → Cloudflare Access 身份验证 → 管理 API → PostgreSQL
```

`lib/danmu/client.ts` 中的 client 指上游 HTTP 客户端，属于服务端适配层，不应移到浏览器。编辑内容和访客生成内容必须继续分开，不能把实时留言导出成普通页面配置来代替数据库。

### 分析与验证边界

已扫描目录和引用关系，重点检查所有页面、主要组件、内容模型、样式、资源引用、API 入口与发布链路。本轮执行：

- `npm run verify:content`：通过，包括 56 张内容图片、6 段首页视频及首帧、54 首音乐的完整性检查。
- `npm run typecheck`：通过。
- `npm run lint`：通过。
- `npm test`：23 个测试文件、111 项测试通过。

这些是源码与自动化检查基线，**不等于已经完成浏览器视觉回归、真实数据库/监听器联调或生产验收**。本轮未启动部署，未执行生产构建，未逐张审美检查所有图片。当前 UI 设计判断来自源码和样式。

## 2. Current Page Structure

### 全局页面骨架

所有页面都经过 `app/layout.tsx`：跳转到正文链接 → `SiteHeader`（品牌、`VisitorBanner`、`SiteNavigation`）→ `main#main-content` → `MusicPlayer` → `SiteFooter` → `CloudflareAnalytics`。

没有独立 `SiteLayout`、`PageLayout`、管理 route group layout。`.shell`、`.page-shell`、`.manager-page` 等 CSS class 承担容器和页面布局。管理页同样处于根布局下；不能在重构时无意去掉播放器或头尾部。`calf-note` 页面自己又输出一个 `main`，属于后续可独立修正的语义问题。

### 公开页面

| URL | 文件 | 区块与行为 |
| --- | --- | --- |
| `/` | `app/page.tsx` | WebSite JSON-LD；HomeDoodles；标题、副标题、引导箭头/曲线、说明页 CTA；MomentReplay 首页片段轮播和弹幕；TimelineExplorer 事件照片时间线；TimelineJourneyTraveler 滚动路径角色；点击事件打开详情、评分、评论、视频 |
| `/people` | `app/people/page.tsx` | PeopleDirectory 搜索栏、结果计数、PersonCard 网格、空结果/清除；查询同步 `?q=` |
| `/people/[slug]` | `app/people/[slug]/page.tsx` | 静态 params/动态 metadata；ProfilePage JSON-LD；返回入口；封面、名字、别名、摘要、社交、事实统计、标签；可选资料来源；按日期排序的视频列表。当前页面本身没有评分/留言区 |
| `/ranking` | `app/ranking/page.tsx` | RankingBoard：榜单切换、五档排序区、候选区、拖放/移动操作、独立本地保存、重置、分享/导出海报等 |
| `/stats` | `app/stats/page.tsx` | 页面标题；RatingStats 行程评分汇总、评分排行/分布展示、状态提示；选择事件复用 TimelineEventModal。此页统计行程，不是人物目录 |
| `/say` | `app/say/page.tsx` | NiurenNoteWall：品牌插画、收件人、投稿表单、待审核反馈、昵称筛选、排序、置顶、点赞、纸条展示、桌面翻页/移动端加载；开发环境传 demo 数据 |
| `/danmu` | `app/danmu/page.tsx` | 页面标题、Suspense；实时 1/5/10 分钟刷屏榜；本场 Top 50/无场次或上游不可用时尝试今日降级；最近一场热度折线图；采集解释、加载/异常/刷新提示、复制弹幕 |
| `/danmu/hot` | `app/danmu/hot/page.tsx` | 页面标题；精选历史弹幕榜，刷屏榜/点赞榜/我的收藏切换、点赞与收藏操作；与实时弹幕采集统计是不同业务 |
| `/games/blind` | `app/games/blind/page.tsx` | BlindRankingGame：基于人物数据的种子随机盲排、槽位选择、重开、GameShareDialog/海报；metadata noindex |
| `/games/bracket` | `app/games/bracket/page.tsx` | BracketGame：人物种子抽签、逐轮二选一、冠军结果、重开、分享海报；metadata noindex |
| `/calf-note` | `app/calf-note/page.tsx` | 小牛标记、眉题、标题、说明段落、结语、回首页时间线锚点；不是独立 Quote 系统 |
| `/privacy` | `app/privacy/page.tsx` | 标题、简介、更新时间；设备/评分/留言/便利贴/热榜/分析/控制等 7 组说明 |

首页到说明页、目录到人物详情是普通链接；首页时间线和评分页共用事件弹窗。全局导航不是完整路由目录：不能因为页面未在主导航出现就删掉它。游戏 seed 和人物搜索 q 是 URL 行为的一部分。

### 管理页面

| URL | 主组件/数据 | 可访问条件 |
| --- | --- | --- |
| `/manage` | PeopleManager；人物编辑、图片、来源、社交、关联视频 | development 页面；写 API 还校验本机同源 |
| `/manage/events` | TimelineEventsManager；事件字段、图片、自由文本参与者、视频 | 同上 |
| `/manage/videos` | VideosManager；全局视频库、BilibiliImporter | 同上 |
| `/manage/home` | HomeMomentsManager；顺序、启用、焦点、弹幕、上传转码 | 同上 |
| `/manage/music` | MusicManager；曲库、上传转 MP3、播放器配置 | 同上 |
| `/manage/ranking` | RankingManager；多榜单、候选项图片 | 同上 |
| `/manage/comments` | CommentManager；人物/事件留言及便利贴统一审核 | `getCommentAdminIdentity`；线上 Cloudflare Access/管理员校验 |
| `/manage/danmu-hot` | DanmuHotManager；候选同步、精选、文本变体合并 | 同类身份校验；开发/线上导航不同 |

大部分管理页重复 `manager-page shell`、`manager-heading`、说明和 `ManageNav`。线上审核页导航另有实现，抽 Layout 时仍需保留访问策略差异。

### 系统入口与 SEO

- `app/not-found.tsx`：404 内容与返回 CTA。
- `/health`：运行配置、数据库/迁移可用性检查，不是视觉页面。
- `/sitemap.xml`：当前列出首页、目录、ranking、stats、say、danmu/hot、privacy、人物详情；没有列出 calf-note 和 danmu。是否补充是 SEO 决策，不应在本次模板化中默默变更。
- `/robots.txt`：屏蔽 health/manage/api。
- `app/opengraph-image.tsx`、`app/icon.svg`：分享图片与应用图标；也属于换站检查面。

### API 清单（Current Architecture）

文件按 URL 对应 `app/<URL>/route.ts`。这些契约应优先保持不变。

| URL | 方法 | 职责 |
| --- | --- | --- |
| `/api/v1/ratings` | GET | 人物评分汇总 |
| `/api/v1/people/[id]/rating` | GET, PUT | 人物评分读取/写入 |
| `/api/v1/event-ratings` | GET | 事件评分汇总 |
| `/api/v1/events/[id]/rating` | GET, PUT | 事件评分读取/写入 |
| `/api/v1/people/[id]/comments` | GET, POST | 人物公开留言、投稿 |
| `/api/v1/events/[id]/comments` | GET, POST | 事件公开留言、投稿 |
| `/api/v1/comments` | GET | 公共留言 feed，首页弹幕来源之一 |
| `/api/v1/visitors` | POST | 访客登记和计数 |
| `/api/v1/notes` | GET, POST | 便利贴列表/投稿 |
| `/api/v1/notes/[id]/like` | PUT | 便利贴点赞状态 |
| `/api/v1/danmu/live` | GET | 上游直播/采集状态 |
| `/api/v1/danmu/sessions` | GET | 上游直播场次 |
| `/api/v1/danmu/messages` | GET | 上游近期消息 |
| `/api/v1/danmu/message-counts` | GET | 时间桶消息统计 |
| `/api/v1/danmu/top-messages` | GET | 本场/今日榜单 |
| `/api/v1/danmu/realtime-top-messages` | GET | 短时间窗口榜单 |
| `/api/v1/danmu/hot` | GET | 精选热榜 |
| `/api/v1/danmu/hot/[id]/reaction` | PUT | 热榜反应状态 |
| `/api/manage/people` | POST | 保存人物 JSON |
| `/api/manage/timeline-events` | POST | 保存事件 JSON |
| `/api/manage/videos` | POST | 保存视频 JSON |
| `/api/manage/home-moments` | POST | 保存首页 JSON |
| `/api/manage/music` | POST | 保存音乐 JSON |
| `/api/manage/ranking` | POST | 保存榜单 JSON |
| `/api/manage/bilibili` | POST | Bilibili 解析、封面与视频库更新 |
| `/api/manage/images` | POST | 本地图片上传 |
| `/api/manage/audio` | POST | 音频上传/转码 |
| `/api/manage/home-video` | POST | 首页视频转码/生成封面 |
| `/api/manage/comments` | GET, PATCH | 审核队列/审核动作 |
| `/api/manage/danmu-hot` | GET, POST, PATCH | 热榜候选、同步、编辑 |
| `/health` | GET | 健康检查 |

## 3. Reusable Modules

### Layout 层

- 保留根布局的框架职责；逐步提取 SiteLayout、PageLayout、ManageLayout（普通包装组件即可，不必调整 URL）。
- SiteHeader/Footer/Navigation 已存在，改为接收品牌、链接、文案和导航展示策略。
- Section/Container 只统一重复的宽度、间距、标题结构与语义；不包装每一个 div。
- 头部访客计数、音乐、分析脚本是独立能力，通过设置与服务端能力状态控制。

### Block / Section 层

| 目标模块 | 当前来源 | 抽象建议 |
| --- | --- | --- |
| JourneySection | 首页 + HomeDoodles + MomentReplay + TimelineExplorer + Traveler | 当前首页组合块；保留连续路径联动，配置标题/CTA/精选内容/事件/装饰 |
| HeroSection | 首页 moment-hero | 先作为 Journey 内部组件，不预建 fullscreen 等未用布局 |
| TimelineSection | TimelineExplorer | 注入事件、文案、标记资源，保留路径计算与事件选择 |
| ProfileGridSection / ProfileHeader | PeopleDirectory、人物页、PersonModal | 分离人物内容、搜索逻辑、摘要/详情展示 |
| VideoListSection | 人物页、人物弹窗、事件弹窗 | 同一视频模型，页面/紧凑列表两种已存在形式 |
| RatingsSection | RatingStats | 专用评分统计模块，不泛化成任意指标仪表盘 |
| RichTextSection | calf-note、privacy | 段落/有标题段落/结语/可选链接，结构化数据，不引入任意 HTML |
| NoteWallSection | NiurenNoteWall | 收件人/文案/插画可配置，投稿与分页状态保留专用实现 |
| RankingSection、LiveChatSection、HotMessagesSection | 对应 board/dashboard | 可复用领域模块；第一轮保持专用页面，不强塞统一 renderer |

当前没有独立 Gallery、Quote、Story、CTA 大区块系统。图片集合主要附着于人物/事件/视频；说明文字可以由 RichText 承载；CTA 先抽成链接配置。不要为了满足模块名清单创造不存在的页面。

### UI 与交互层

优先抽 Dialog、VideoCard/VideoList、TagList、SectionHeading、EmptyState、必要的 Button 样式入口。Card 只覆盖人物摘要、时间线照片卡等真实复用面，不把评论、纸条、排行榜统统改成同一种结构。

交互复用顺序：弹窗焦点/滚动锁 → 视频列表 → 评分/评论已有公共控件 → 媒体播放与源切换逻辑。排序、轮播、图表、纸条排版应保持各自领域控制器。已有多榜单/排序切换 UI，但没有现成通用 Tabs；只有多个地方确实采用同一键盘与 ARIA 语义时再抽 Tabs。

## 4. Current Component Map

“可复用”指经过内容/主题参数化后的潜力，不表示现在已经与站点无关。无 `use client` 的组件也可能被客户端组件引用；表中不将它们一概判定为仅服务端执行。

| Component | Location | Responsibility | Reusable | Notes |
| --- | --- | --- | --- | --- |
| SiteHeader | `components/site-header.tsx` | 品牌、访客、导航 | 高 | logo 路径/比例固定 |
| SiteNavigation | `components/site-navigation.tsx` | 高亮、更多、移动导航 | 高 | 链接和短标签硬编码 |
| SiteFooter | `components/site-footer.tsx` | 版权、隐私、纠错 | 高 | 固定隐私路由，直接读 copy |
| VisitorBanner | `components/visitor-banner.tsx` | 计数展示 | 高 | 请求复用 visitor-client |
| MusicPlayer | `components/music-player.tsx` | 播放/曲目/音量/可见性/线路恢复 | 高 | 533 行，站点文案和路径策略混入 |
| CloudflareAnalytics | `components/cloudflare-analytics.tsx` | 环境配置分析脚本 | 高 | 集成适配，不是业务内容 |
| JsonLd | `components/json-ld.tsx` | 安全输出结构化数据 | 高 | 数据由页面给定 |
| HomeDoodles | `components/home-doodles.tsx` | 首页装饰占位 | 中 | 样式内绑定 koboyo 素材 |
| MomentReplay | `components/moment-replay.tsx` | 片段轮播/播放恢复/弹幕 | 高 | 410 行；部分行为常量在内部 |
| TimelineExplorer | `components/timeline-explorer.tsx` | 曲线路径、照片卡、事件弹窗 | 高 | 143 行；几何参数与 CSS 联动 |
| TimelineJourneyTraveler | `components/timeline-journey-traveler.tsx` | 跨区块路径和角色移动 | 中高 | 依赖特定祖先和 data 属性 |
| TimelineEventModal | `components/timeline-event-modal.tsx` | 事件详情、评分、留言、视频 | 高 | 与 PersonModal 重复弹窗/视频结构 |
| PeopleDirectory | `components/people-directory.tsx` | 搜索、URL 查询、网格 | 高 | copy 和路径依赖 |
| PersonCard | `components/person-card.tsx` | 人物摘要卡 | 高 | 从 ID 数字推导展示编号 |
| PersonModal | `components/person-modal.tsx` | 人物评分、留言、视频 | 高 | 当前 app/components 未发现调用方；保留待确认 |
| PersonCommentsDialog | `components/person-comments-dialog.tsx` | 人物留言弹窗 | 高 | 当前未发现调用方，不能当作已在页面展示 |
| PersonComments / EventComments | `components/person-comments.tsx` | 投稿、分页、审核反馈 | 高 | 已有公共 CommentsBoard，保留两种目标适配 |
| RatingWidget / EventRatingWidget | `components/rating-widget.tsx` | 五星评分 | 高 | 已有公共 RatingControl |
| RatingStats | `components/rating-stats.tsx` | 事件评分统计 | 高 | response 沿用 personId 命名 |
| RankingBoard | `components/ranking-board.tsx` | 多榜单拖排、存储、分享 | 高 | 415 行；不能仅抽卡片忽视状态模型 |
| NiurenNoteWall | `components/niuren-note-wall.tsx` | 留言纸条墙完整交互 | 高 | 589 行；品牌插画/文案/排版估算混合 |
| DanmuDashboard | `components/danmu-dashboard.tsx` | 轮询、排名、热度图 | 高 | 内部 VolumeStory、状态/文案/颜色 |
| DanmuHotBoard | `components/danmu-hot-board.tsx` | 精选排行与反应 | 高 | 与实时榜单数据语义不同 |
| DanmakuWall | `components/danmaku-wall.tsx` | 独立滚动弹幕墙 | 中高 | 未发现当前页面调用，JSON/解析器也保留着 |
| BlindRankingGame | `components/blind-ranking-game.tsx` | 盲排流程 | 高 | 目前输入 PersonSummary |
| BracketGame | `components/bracket-game.tsx` | 淘汰赛流程 | 高 | 算法已在 lib/games.ts |
| GameShareDialog | `components/game-share-dialog.tsx` | 游戏海报分享弹窗 | 高 | 与其他弹窗交互不完全相同 |
| SocialLinks | `components/social-links.tsx` | 外部社交资料链接 | 高 | 已接收 links |
| Icons | `components/icons.tsx` | 搜索/箭头/播放 SVG | 高 | 通用图标留引擎层 |
| ManageNav | `components/manage-nav.tsx` | 本地管理导航 | 高 | 固定路由与 active 联合类型 |
| PeopleManager | `components/people-manager.tsx` | 人物表单与图片/视频编辑 | 领域复用 | 字段与 Person 模型绑定 |
| TimelineEventsManager | `components/timeline-events-manager.tsx` | 行程编辑 | 领域复用 | 不应强行把参与者改成 Profile ID |
| VideosManager | `components/videos-manager.tsx` | 视频资料库 | 领域复用 | Bilibili 能力可保留适配器 |
| HomeMomentsManager | `components/home-moments-manager.tsx` | 精选片段设置 | 领域复用 | 文件路径与 schema 联动 |
| MusicManager | `components/music-manager.tsx` | 音乐配置/上传 | 领域复用 | 保存本地 JSON |
| RankingManager | `components/ranking-manager.tsx` | 榜单候选编辑 | 领域复用 | 数据已经不限于人物 |
| CommentManager | `components/comment-manager.tsx` | 多来源统一审核 | 领域复用 | 线上权限边界不可弱化 |
| DanmuHotManager | `components/danmu-hot-manager.tsx` | 热榜精选与合并 | 领域复用 | 数据库与上游同步 |
| BilibiliImporter | `components/bilibili-importer.tsx` | 导入入口 | 平台适配 | 不等于通用多平台视频导入 |

## 5. Hardcoded Content

### 已经抽离的内容：继续保留

| 文件 | 内容 | 后续处理 |
| --- | --- | --- |
| `content/site-copy.json` | 16 组站点、导航、首页、人物、SEO、页脚、隐私等文案 | 补齐缺失组，先不强制拆成许多小文件 |
| `content/people.json` | 名字、别名、日期、简介、标签、图片、社交、来源、videoIds | 保留字段/ID/slug；可增加明确 displayNumber |
| `content/timeline-events.json` | 时间、地点、参与者、摘要、标签、图片、videoIds、来源 | 保留事件模型；参与者是自由文本 |
| `content/videos.json` | BVID、视频 URL、标题、日期、来源、封面 | 保留单一视频库和 ID 引用 |
| `content/home-moments.json` | 轮播间隔、片段/首帧路径、短标题、顺序、开关、桌面/移动焦点、弹幕 | 保留焦点配置，扩展标题显示等必要字段 |
| `content/music.json` | 播放器开关、按钮/空态文案、曲目/歌手/音频路径 | 补充可配置播放策略，与恢复算法分开 |
| `content/ranking-items.json` | 榜单标题、说明、候选项名称/图片 | 增加或关联档位显示配置 |
| `content/danmaku.json` | 静态弹幕及展示文案 | 标记当前未接入，不误认为实时弹幕数据库 |

`lib/copy.ts` 只是直接导出 JSON；现有 TypeScript 推导不等于具有运行时完整 schema。`content/COPY_GUIDE.md` 还描述了一些当前首页不渲染的旧字段/独立弹幕墙，需要后续与实际使用同步。

### 仍散落在实现中的内容

| 类别 | 当前位置与实例 | 目标位置 |
| --- | --- | --- |
| 站点品牌 | `site-header.tsx` 的 `/images/site-brand.png` 和尺寸；`app/icon.svg`；`layout.tsx` 的 lang/locale/themeColor | `config/site.ts`、品牌资源清单、theme |
| 导航/外链 | `site-navigation.tsx` 虎牙直播间、KOOK 社区、短标签、主/更多分类；`manage-nav.tsx` 管理链接 | `config/navigation.ts`；管理导航保留权限分组 |
| CTA/返回链接 | `app/page.tsx`、calf-note、人物页、site-footer、person-card | `config/routes.ts` 路由 helper + 页面 CTA 数据 |
| 行程标签 | `timeline-event-modal.tsx` 的“行程记录”“地点”“同行”“这次行程的影像”“去 B 站考古”和空态 | `site-copy.json` 的 event/video 组 |
| 纸条内容 | `niuren-note-wall.tsx` 的“TO：牛人”、表单、提示、牛插画及时间戳查询串 | noteWall 内容配置/branding manifest |
| 初始/演示留言 | `lib/niuren-note-initial.ts`、`lib/niuren-note-demo.ts` 的昵称、日期、正文 | `content/demo/notes.json`；保持仅开发展示，不自动导入生产 |
| 弹幕与评分文案 | `danmu-dashboard.tsx`、`danmu-hot-board.tsx`、`rating-stats.tsx`、`rating-widget.tsx`、`person-comments.tsx` | 领域文案组；错误语义和限流规则留引擎 |
| 页面眉题/SEO | `app/danmu/hot/page.tsx` 几乎全部标题描述；`app/danmu/page.tsx` 和 stats 的英文眉题/加载文案；管理页标题 | 页面内容和 metadata 配置 |
| 播放器 | `music-player.tsx` 的“牛人电台”、按钮状态、默认 10 秒起播/音量、`/ranking` 默认收起 | copy、播放器策略、路由策略 |
| 轮播行为 | `moment-replay.tsx` 的 0.9 播放速率、轨道位置、路线存储 key；`home-moments.ts` 的“行程影像”与反查首个人物 | 策略/领域文案；可配置明确署名，保留当前反查作为兼容 fallback |
| 排名档位 | `lib/ranking.ts` 的“夯/顶级/人上人/NPC/拉完了”、说明，以及固定键的初始化 | 先抽显示标签与颜色；动态档位数量是更高风险独立变更 |
| 分享品牌和 URL | `lib/ranking-poster.ts`、`lib/game-posters.ts` 的“三千牛棚”、`niu123.net`、二维码地址、游戏标题 | siteConfig、routes、share copy、poster theme |
| 日期与语言 | `lib/format.ts`、search、dashboard、notes、poster 中 zh-CN/Asia/Shanghai | format 配置；上游统计时区另设服务端业务设置，不能只换显示时区 |
| 媒体域名 | `lib/media-sources.ts` 的两条 `niu123.net` 音视频线路 | `config/media.ts`；与 Next CSP、Nginx 配置联动 |
| 样式内容 | `globals.css` 的 `.hero::before` 固定“2024—2026”、装饰资源 URL、纸张纹理 SVG 内部颜色 | 年份作为内容（先核实旧 class 是否仍生效）；装饰 theme；纹理 CSS token |
| 图表/图像颜色 | `danmu-dashboard.tsx` SVG stopColor；OG 内联色彩；两类 canvas poster 色板 | CSS 语义变量及可供非 DOM 渲染器读取的 theme 值 |
| 存储命名 | `ranking-board.tsx`、`music-player.tsx`、`moment-replay.tsx` 的 niuren 前缀；rating/visitor device 的 cookie 名 | site namespace，旧站保留现有键；数据库表名先不重命名 |
| 发布品牌 | CI build arg 正式域名、Compose 默认镜像/数据库名、health service 标记、Nginx 示例 | 独立部署配置；不能承诺只改正文 JSON 就完成上线换域名 |

URL 不应全部移进业务内容：社交/CTA/视频地址是配置；内部 API 路由是引擎契约；Bilibili 解析允许域名、CSP 和同源验证是平台/安全策略；JSON-LD 的 schema.org 是协议常量。后两类不能作为任意文本随意替换。

## 6. Coupling Problems

1. **组件直接导入全站 copy/config。** 便于当前维护，但无法在同一渲染中可靠地展示另一站内容，也让客户端入口携带全站文案依赖。页面/section 应注入本模块所需 props；不把全部 site bundle 通过一个大型客户端 Context 下发。
2. **内容加载与校验、类型混在 lib。** `content.ts`、videos、music、timeline-events、home-moments、ranking-items 同时持有 JSON import、Zod、fs 与导出数据。目标拆成纯类型/schema、服务端 loader、资源校验。现有组件的 `import type` 可擦除，不应误报为已经把 fs 打包到浏览器。
3. **视频提供方与通用展示混合。** `Video` 强制 bvid/bilibiliUrl，导入、校验、按钮都默认 B 站。先统一 VideoList 和平台链接显示；有第二种提供方的真实需求时再增加 `provider` 判别联合和适配器，保留旧字段转换。当前 CSP 禁止 iframe，加入 YouTube 嵌入属于新增能力，不能仅换 URL 宣称已支持。
4. **首页 section 存在隐式结构契约。** Traveler 寻找 `[data-timeline-journey]` 和 order 0/2 路径并生成中段；SVG、时间线几何和 CSS 定位相互依赖。第一版 renderer 应把首页 Journey 视为组合块，不能把 hero/timeline 任意分散排序。
5. **全局 CSS 层叠过多。** `.hero` 旧版视觉、后续 moment 样式、多个 media block、导航和纸条重写并存；通用 `nav` 等元素选择器容易影响管理页。重复出现不等于可以安全删除：同一选择器的后置规则可能是有意覆盖，需结合实际匹配和截图验证。
6. **设计并非一套根变量可控。** 已有 paper/ink/forest/brass/stamp 变量，但大量暖白、青绿、深蓝、红色仍直接使用 hex/rgba；字体、阴影、卡片圆角、1180px 容器等重复。只修改 `:root` 当前不能换完整风格。
7. **资源嵌入 CSS/JSX。** 牛角色、牛便利贴、koboyo 装饰以及 logo 是当前站的品牌/主题素材；几何布局是引擎能力。移动端焦点已在 JSON，是应该保留的正面例子。
8. **弹窗重复但行为不一致。** PersonModal、TimelineEventModal、PersonCommentsDialog 都实现焦点恢复、Escape、Tab 和锁滚动；可聚合 Dialog。GameShareDialog 和 ranking 分享预览也有弹窗行为，但不能未经验证统一，尤其需要处理叠加弹窗的锁与焦点。
9. **视频列表重复。** 人物详情页、人物弹窗和事件弹窗重复封面/编号 fallback、日期、来源和外链；标题层级、描述是否显示、封面尺寸不同，适合少量 variant。
10. **评论/评分并非全新重复实现。** 已有 CommentsBoard/RatingControl 和人物/事件 wrapper。应扩大其文案注入，不重写为另一套“通用交互框架”。事件评分响应沿用 personId；先在适配层转成 targetId，保持 API 与数据迁移独立。
11. **ID 承担展示与关联。** PersonCard 从 ID 取数字作为编号；首页按视频反查第一个人物；视频 ID 同时被多个内容集合引用。新站不能把 slug/ID 当普通文案改，旧站更不能因抽象重生成主键。
12. **存储与部署也有站点边界。** browser key、cookie、数据库、音频卷、构建时公开域名、监听器房间配置都要隔离。只增加 ACTIVE_SITE 而共享这些东西会串数据；首版选择一个部署一个站点。
13. **资源路径与写入方形成契约。** 多个 schema 限制 `/images/`、`/images/ranking/`、`/videos/home/`、`/audio/`；管理 API、存储工具、verify-content 同样依赖。重排资源目录必须同步四者，保留路径越界检查。
14. **测试中有站点样本依赖。** content 测试包含特定人物 slug/日期，notes 测试固定初始 10 条；这些是当前站数据回归，不应成为每个新站的引擎约束。后续区分模板合约测试与站点 fixture 测试。
15. **部分保留实现不在当前页面路径中。** PersonModal、PersonCommentsDialog、DanmakuWall 未发现调用；CSS 的旧 hero 类也是待确认候选。先登记使用状态，之后经确认再去除，不能把它们当作当前体验直接删减。

## 7. Proposed Architecture

### Target Architecture（未实现）

保留项目根结构，不为了整齐搬到 `src/`。保留 App Router 文件和 API URL，以薄页面装配层连接内容与组件。分批搬动实现时可保留旧文件 re-export，避免一次改动所有 import。

```text
app/                         # 原路由、metadata、API、根布局继续保留
components/
  layout/                    # SiteHeader/Footer/Navigation、Container、SectionHeading
  ui/                        # Dialog、必要的 Button/Card/TagList/EmptyState
  profiles/                  # ProfileHeader、PersonCard、PeopleDirectory
  timeline/                  # TimelineExplorer、EventDialog、JourneyTraveler
  media/                     # MomentReplay、MusicPlayer、VideoList/VideoCard
  community/                 # 评分、评论、便利贴、弹幕
  ranking/                   # 拖排、结果和分享 UI
  games/                     # 两种游戏流程和 GameShareDialog
  admin/                     # 原 manager 组件；保留平台导入表单
layouts/
  site-layout.tsx
  page-layout.tsx
  manage-layout.tsx
sections/
  journey-section.tsx        # Hero + Replay + Timeline + Traveler 的组合契约
  hero-section.tsx            # 初期只由 Journey 使用
  rich-text-section.tsx
  profile-grid-section.tsx    # 按实际迁移时机加入
  video-list-section.tsx
  ratings-section.tsx
  section-renderer.tsx       # 简单 switch，不做插件注册系统
config/
  site.ts                    # 公开品牌、语言、namespace、能力展示设置
  navigation.ts              # public navigation；管理导航可独立导出
  routes.ts                  # 页面 URL/metadata helper；保留原 URL
  media.ts                   # 公开媒体线路、播放策略
content/
  site-copy.json             # 保留并补齐，内容编辑仍使用 JSON
  people.json
  timeline-events.json
  videos.json
  home-moments.json
  music.json
  ranking-items.json
  danmaku.json
  pages/                     # 页面组合配置；schema 阶段再增加
  demo/notes.json             # 当前站演示内容，显式开发启用
  assets.ts                  # 品牌/主题素材清单（路径与尺寸）
  theme.ts                   # 当前站主题值；可构建生成 CSS，作为唯一值来源
lib/
  schemas/                   # 纯 Zod 与推导类型，不读文件，不直接 import 当前站 JSON
  content/                   # 服务端 loader、关联解析、public DTO
  interaction/               # 有真实复用的焦点/媒体/排序等工具
  ...                        # 现有数据库、安全、审核、上游适配、算法先保留
styles/
  tokens.css                 # 语义 token/兼容旧变量桥接
  base.css                   # reset、基础语义、可访问性
  layout.css
  components/                # 按模块拆分，保持原层叠顺序
public/
  images/                    # 第一轮保留全部旧 URL
  videos/home/
  audio/
```

规则：组件不读 JSON，不知道当前人物/站名；loader 知道数据结构与引用，但默认数据源只在内容入口选择；服务器密钥留环境变量；API 协议、数据库算法与业务能力仍属于引擎。

不采用全量运行时动态 import、不引入通用 CMS、不新增任意 HTML/JS 配置、不为每个页面建立万能“积木树”。只在重复或需要变更顺序的 section 使用 renderer，复杂交互页继续薄页面加领域组件。

### 文件处理原则

- **保留**：全部 `app` 路由路径、数据库 SQL、发布脚本、内容 ID/slug、核心安全检查、现有数据文件和资源 URL。
- **修改**：页面装配、组件 props、`lib/site.ts`/`copy.ts` 兼容出口、内容 loader、全局 CSS 引用、海报参数、校验脚本；每项在下方分阶段处理。
- **拆分**：重复 Dialog/VideoList、页面 heading/layout；大型播放器、回放、纸条和排名组件按交互边界渐进拆，不以行数为唯一标准。
- **新建**：config、素材清单、模块文案、少量布局/UI、theme、可选页面 schema。
- **不立即删除**：未引用组件、旧 CSS；也不重命名 PostgreSQL 表和线上环境变量。

## 8. Proposed Content Model

### 选择 TS + JSON

编辑数据继续使用 JSON，以兼容现有本地管理工具。公开 site/navigation/media 配置可使用 TypeScript，便于约束与 helper；不把可编辑 JSON 全部改成 TS。页面 schema 在 Phase 4 引入 JSON，并在服务端加载时用 Zod 校验。以 Zod 作为运行时真相、`z.infer` 作为 TS 类型，避免重复维护两套不一致约束。

以下是**目标接口草案，不是现有 API**。列出完整的首批配置边界；已有 Person/Video/TimelineEvent 数据字段保持第 5 节所述现状，不在本轮重定义成“任何对象”。

```ts
export type LinkConfig = {
  label: string;
  href: string;
  external?: boolean;
};

export type ImageAsset = {
  src: string;
  alt: string;
  width: number;
  height: number;
};

export type NavigationItem = LinkConfig & {
  id: string;
  shortLabel?: string;
  kind: "static" | "interactive" | "external";
  exact?: boolean;
  placement: "primary" | "more";
  mobile: "primary" | "more";
};

export type SiteConfig = {
  id: string;
  name: string;
  shortName: string;
  description: string;
  url: string;
  locale: string;
  htmlLang: string;
  timeZone: string;
  storageNamespace: string;
  branding: {
    logo: ImageAsset;
    icon: string;
    traveler: ImageAsset;
    noteIllustration: ImageAsset;
  };
  navigation: NavigationItem[];
  footerLinks: LinkConfig[];
  socialLinks: LinkConfig[];
  features: {
    music: boolean;
    visitors: boolean;
    ratings: boolean;
    comments: boolean;
    notes: boolean;
    liveChat: boolean;
    hotMessages: boolean;
    games: boolean;
  };
};

export type MediaConfig = {
  sourceBases: string[]; // 保留空字符串表示同源的当前约定
  defaultSourceIndex: number;
  replayPlaybackRate: number;
  musicStartSeconds: number;
  musicDefaultVolume: number;
  collapsedOnPaths: string[];
};

export type SectionBase = {
  id: string; // 稳定实例 ID；兼作明确配置的 anchor，不从标题生成
  enabled?: boolean;
  spacing?: "normal" | "compact";
};

export type HeroConfig = {
  title: string;
  subtitle?: string;
  cta?: LinkConfig & { icon?: "arrow" | "note" };
};

export type JourneySectionConfig = SectionBase & {
  type: "journey";
  hero: HeroConfig;
  momentVideoIds: string[]; // 指向 home-moments 中的 videoId
  eventIds: string[];      // 指向 timeline-events
  timelineAnchor: string;  // 当前保留 timeline-title
  timelineLabel: string;
  decoration: "illustrated" | "none";
};

export type RichTextSectionConfig = SectionBase & {
  type: "rich-text";
  eyebrow?: string;
  title: string;
  introduction?: string;
  updatedLabel?: string;
  blocks: Array<{ id: string; title?: string; paragraphs: string[] }>;
  closing?: string[];
  cta?: LinkConfig;
};

export type ProfileGridSectionConfig = SectionBase & {
  type: "profile-grid";
  title?: string;
  profileIds: string[];
  searchable: boolean;
};

export type VideoListSectionConfig = SectionBase & {
  type: "video-list";
  title: string;
  videoIds: string[];
  variant: "page" | "compact";
};

export type RatingsSectionConfig = SectionBase & {
  type: "rating-stats";
  title: string;
  description?: string;
  eventIds: string[];
};

export type PageSection =
  | JourneySectionConfig
  | RichTextSectionConfig
  | ProfileGridSectionConfig
  | VideoListSectionConfig
  | RatingsSectionConfig;

export type PageConfig = {
  id: string;
  path: string;
  seo: {
    title: string;
    description: string;
    index: boolean;
    includeInSitemap: boolean;
  };
  sections: PageSection[];
};
```

首个落地范围只有 Journey 和 RichText。其余类型在相应区块迁移后才加入实际联合；不要在配置中允许 renderer 尚未实现的 type。路由文件仍决定 Next.js 路由存在与否，`page.path` 只是与路由注册表核对的内容元数据，不是动态路由创建器。

### Schema 与 renderer 约束

1. 每个 section 使用 `type` 判别，服务端简单 switch 并做穷尽检查；未知类型在内容校验时失败，不悄悄隐藏。
2. ID/anchor 在页面内唯一，视频/人物/事件引用必须存在；不能借用标题作 key。保留日期、HTTPS、文件存在性、路径范围和重复引用检查。
3. `enabled` 缺省为 true；空数组语义明确：允许渲染空态或隐藏块由类型决定。当前 home-moments 要求至少启用一项，若要支持关闭整个 Journey，应在入口先不加载该可选能力，而不是全局放宽旧校验。
4. loader 解析 ID 为模块 DTO。客户端只接收该区块的数据和文案，不接收 Map、函数、fs 对象或服务端环境配置。
5. renderer 保留 `timeline-title`、标题层级、main 唯一性及现有 CSS hook。重排以完整 Journey 为单位；若以后真的要独立 Hero/Timeline，先显式重建路径关联契约。
6. SiteConfig.features 是展示意图，实际能力还受环境与服务端可用性约束；不代替 API 授权。隐藏导航不代表接口禁用。
7. 站点文案按作用域注入，如 `labels={copy.event}`；内部 API 返回的错误可以有稳定 code，客户端再映射文案，但不在第一阶段重写所有协议。
8. 排名档位第一步仅配置 label/description/color，保留 hang/top/excellent/npc/la 及旧存储版本。若将数量也参数化，需单独迁移 RankingState、海报、归一化算法与本地存储。

## 9. Theme / Design System

### Current Architecture

已有 `--paper`、`--paper-light`、`--paper-deep`、`--ink`、`--ink-soft`、`--forest`、`--forest-dark`、`--brass`、`--brass-light`、`--stamp`、`--line`、`--shadow`。这是一组现有视觉值，而非完整语义 token 系统。

视觉特点包括纸张/纹理、手绘曲线、照片卡倾斜、胶带/图钉、圆角深色面板、彩色纸条、涂鸦和品牌角色。这些应作为当前站默认 theme 保留，而不是新模板唯一外观。

### Target Architecture

| 层次 | 建议 token | 用途 |
| --- | --- | --- |
| 色彩 | primary/secondary/accent/background/surface/surface-muted/text/text-muted/border | 替代纸张/森林等风格专属含义 |
| 状态/图表 | success/warning/danger/focus、chart-primary/chart-secondary | 状态、评分、趋势图；不与装饰色混同 |
| 排名/纸条色板 | ranking tier 色板、note palette | 与类别稳定 ID 关联，不依赖数组位置猜颜色 |
| 字体 | font-body/font-heading/font-mono、字号阶梯、正文/标题行高 | 切换字体，同时保留中文换行与长标题适配 |
| 间距 | space-1…space-6、section-gap、page-padding、card-padding | 统一可见间距；无需把每个 1px 都变成 token |
| 形状/阴影 | radius-card/radius-button/radius-dialog、shadow-card/shadow-dialog、border-width | 控制卡片、按钮与浮层 |
| 布局 | container-width、container-narrow、section-gap | `.shell` 和 section 的公共尺度 |
| 装饰/动效 | texture-opacity、card-tilt、decoration-opacity、motion-duration | 可减弱/关闭当前手绘风格；遵守 reduced-motion |

第一步建立兼容别名，数值从当前实际有效 CSS 提取，不直接采用下面示意以外的新设计：

```css
/* 目标示意：迁移后由当前主题供值，尚未新增此文件 */
:root {
  --color-background: #ece4d3;
  --color-surface: #f8f3e8;
  --color-text: #283128;
  --color-text-muted: #596057;
  --color-primary: #344438;
  --color-accent: #a44f3f;
  --container-width: 1180px;
  --paper: var(--color-background);
  --paper-light: var(--color-surface);
  --ink: var(--color-text);
  --ink-soft: var(--color-text-muted);
  --forest: var(--color-primary);
  --stamp: var(--color-accent);
}
```

主题值建议集中于 `content/theme.ts`，构建生成 CSS custom properties，并为 canvas poster 与 OG 渲染器提供同源纯值对象；生成文件不手工修改。可以先手写 tokens.css 完成网页迁移，再接入生成步骤，但必须明确过渡期唯一值来源，避免永远维护两套色板。SVG 可读取 CSS 变量；Canvas 绘图不会自动继承网页 CSS；OG 图也不能假设读取浏览器 computed style。

### 有限 variants

- VideoList：`page | compact`，对应当前详情页和弹窗的两种展示。
- Dialog：共用行为，保留 profile/event/share 不同内容和宽度，不把内容差异设计为数十个开关。
- Section：只先提供普通/紧凑间距；grid/split 由真实 section 布局承担。
- Hero：当前保留 split 形式；不预实现 centered/fullscreen/image-background。
- 卡片：先保留 directory 与 timeline-photo 两种领域组合，公共 surface 样式可区分 default/bordered；glass/minimal 等到真实新站需要再加。
- 装饰：illustrated/none 有明确复用价值；当前站默认 illustrated。关闭装饰不能让路径计算访问不到必需元素，角色显示和路径算法分开处理。

响应式断点、触控策略、自动播放限制、焦点行为、SVG 坐标换算属于引擎能力。不要把所有几何常量暴露给内容编辑者；时间线的 TOP_PADDING/ROW_GAP 等必须和布局一起验证。CSS Variables 不能直接替换普通 media query 条件，统一断点需 CSS 构建常量或文档契约，并同步 JS matchMedia 与 Image sizes。

## 10. Asset Structure

### Current Architecture

| 位置 | 当前角色 | 分类 |
| --- | --- | --- |
| `public/images/site-brand.png` | 导航品牌图片 | Branding |
| `public/images/timeline-traveler-car.png` | 沿路径移动角色（小车头像） | Branding/theme |
| `public/images/say-note-cow.png` | 便利贴插画 | Branding/theme |
| `app/icon.svg` | 应用图标 | Branding |
| `public/images/decor/koboyo/` | 装饰图形和说明文件 | 当前 theme 的 UI 装饰资源 |
| `public/images/people/*` | 人物照片 | Content |
| `public/images/events/*` | 事件照片 | Content |
| `public/images/videos/*` | 视频封面 | Content |
| `public/images/ranking/*` | 候选项图片 | Content |
| `public/images/home-videos/*` | 首页片段首帧 | Content |
| `public/videos/home/*` | 6 个本地 MP4 片段 | Content |
| `public/audio/*` | 54 个 MP3 及占位文件 | Content/独立部署资源 |
| `components/icons.tsx` 及控制按钮内 SVG | 搜索、箭头、播放等几何 | 可复用 UI |
| `globals.css` 内 data SVG | 噪声、线条等 | Theme，部分含写死颜色 |

没有单独的根 `assets/` 或 `images/` 资源体系。磁盘清单有 143 个 public 文件（包含 README/占位文件），不能把它们全部算成业务图片。内容验证统计与目录文件总数是不同口径。

### 迁移方式

先建立 `content/assets.ts`，集中 logo、traveler、noteIllustration、decorations 的 src/尺寸/alt；保留物理路径。具体人物/事件/视频图片继续由原 JSON 引用，不重复复制到 manifest。

新站可采用 `public/images/branding/`、`public/images/ui/` 和现有领域内容目录；暂不强行新增 `public/assets/content/`，因为会打破现有校验和上传约定。若未来改变目录，必须同时更新：schema → loader → 上传 API/local-image-storage → verify-content → JSON 引用 → 页面/CSS → 部署同步，并验证旧 URL 兼容策略。

替换照片时修改对应 JSON；替换品牌时改素材清单与 app icon 来源；替换装饰时改 theme/manifest；修改首帧焦点使用现有 desktop/mobile focus。SVG 图标继续留可复用引擎，无须把通用箭头变成站点数据。

音频不在 Git/Docker 镜像内，应按现有发布流程增量同步；不要为了整理目录删除 VPS 上的当前音频。

## 11. Migration Plan

### 执行前基线（本轮分析已完成，实施未开始）

保存当前路由、内容校验和测试结果。实施前补桌面/手机截图与核心交互录像或操作清单；建议覆盖 1440、1024、768、390、320 宽度，以及 760/761 等真实断点两侧。优先看首页曲线路径、导航更多菜单、纸条、榜单、弹窗和播放器。

实施前遵守 AGENTS.md：根据实际变更读取本地 `node_modules/next/dist/docs/` 相关指南（布局/路由、服务端与客户端边界、metadata、图片等），不套用旧版 Next 经验。本轮没有编写应用代码。

### Phase 1 — 低风险内容抽离

| 项目 | 计划 |
| --- | --- |
| 新增 | `config/site.ts`、`config/navigation.ts`、`config/routes.ts`、`config/media.ts`、`content/assets.ts`、`content/demo/notes.json` |
| 修改 | `lib/site.ts`/`copy.ts`/`media-sources.ts`（保留兼容出口）；site-header/navigation/footer；app layout/metadata/OG；缺失文案的事件/纸条/弹幕/游戏/管理组件；两个 poster 文件 |
| 内容迁移 | 品牌路径、外链、短导航名、署名/二维码域名、收件人、页眉文案、演示数据、媒体线路；`site-copy.json` 补齐领域组 |
| 保留 | 全部 URL、JSON 主体结构、SQL、cookie 和本地存储旧键、媒体切换算法、实际色彩值 |
| 风险 | 文案拼接/缺省值变化、构建与运行时 URL 不一致、logo 比例变化、二维码仍指旧站 |
| 验证 | 四项现有检查；核对 metadata/OG/二维码/社交链接；长短文案、空可选字段；原站所有内容渲染一致 |

将文案改成参数与迁移 CDN/CSP 分小批次处理。CDN 策略和生产构建域名不是纯文案变更，需单独配置验证。不要让配置错误扩大允许域名范围。

### Phase 2 — 组件抽象与数据边界（中风险）

| 项目 | 计划 |
| --- | --- |
| 新增 | layouts 中的 Page/Manage 包装；Dialog、VideoList/VideoCard、TagList、SectionHeading；Journey/Hero 内部组件；纯 `lib/schemas/*` 与服务端 content loader |
| 修改/拆分 | 人物详情页、PersonModal、TimelineEventModal、PersonCommentsDialog；全部 manager 页面重复外壳；app/page；已有 CommentsBoard/RatingControl 接收 labels |
| 数据迁移 | JSON 内容不搬；将 fs 验证/关联加载与纯 schema/type 分开；旧 lib 导出可暂时 re-export |
| 保留 | URL/锚点/data 属性、视频排序规则、React key、评分/评论 API、异步取消、失败回退 |
| 风险 | 焦点丢失、滚动锁泄漏、弹窗重复 ID、客户端/服务端 import 越界、装配后重新挂载导致状态丢失 |
| 验证 | 原测试 + 有意义的弹窗焦点/Escape/关闭恢复验证；人物与事件视频两种形式；首页路径与 reduced-motion；管理保存/重新加载闭环 |

播放器/纸条/排行榜的深度拆分放在本阶段后半，逐个做并验证，不与 Dialog 一次打包。算法没有内容依赖的部分保留原实现。不能只让展示 loader 读新文件，而忘记管理 API 写旧文件：读取、写入、校验共享服务端内容路径入口。

### Phase 3 — Theme 抽离（视觉回归风险较高）

| 项目 | 计划 |
| --- | --- |
| 新增 | `content/theme.ts`、`styles/tokens.css`、base/layout/module 样式；必要的 theme→CSS 生成工具 |
| 修改 | globals.css 改为按原顺序导入；components 中内联视觉值；OG 和两类海报；图表 SVG；品牌装饰引用 |
| 内容迁移 | 已有 paper/ink 等值映射语义 token；重复色板/字号/圆角/阴影/间距；当前装饰变成默认主题 |
| 保留 | 当前主题计算值、断点行为、路径几何、触控与减少动效能力 |
| 风险 | 规则层叠变化、SVG/data URI 漏换色、Canvas/OG 与网页不一致、长标题和字体替换导致溢出 |
| 验证 | 原站前后多宽度截图；榜单导出图、两个游戏海报、OG；选一套轻微不同配色验证仅改 theme 可生效；恢复默认主题作为当前站交付 |

不要在同一提交同时重排 CSS 与改变视觉值。第二套配色只用于证明主题入口有效，不借此重新设计当前网站。

### Phase 4 — 页面 Schema / Section Renderer（结构与数据关联风险较高）

| 项目 | 计划 |
| --- | --- |
| 新增 | `lib/schemas/page.ts`、`content/pages/home.json`/说明页配置、`sections/section-renderer.tsx`、对应页面 loader |
| 修改 | app/page、calf-note、privacy 先接入；按必要性扩展 people/stats；verify-content 增加 section/引用/anchor 校验 |
| 内容迁移 | 页面标题、说明块、CTA、组合顺序；具体人物/视频只引用 ID，不复制实体 |
| 保留 | 完整 Journey 原子块、固定路由、SEO 策略、专用互动页面和 API |
| 风险 | 无效引用、关闭功能仍触发 loader、React 实例 key 不稳定、路径段断裂、metadata 与实际页面不符 |
| 验证 | 配置正常/未知 type/重复 ID/无效引用/空内容；完整 section 重排；原站 URL 与 anchor；构建中 metadata、sitemap 和页面一致 |

不在这一阶段实现 ACTIVE_SITE。若简单 props/page config 已经满足换站，renderer 可仅保留首批两个类型，不扩展成全站万能入口。

### Phase 5 — 清理和验证（数据/发布触点按最高风险处理）

| 项目 | 计划 |
| --- | --- |
| 新增/修改 | 独立站点样例 fixture 或换站演示配置；README、COPY_GUIDE、本文；测试中的站点依赖；需要时 CI/Compose 的公开部署参数 |
| 删除候选 | 只有确认无运行时使用、无保留需求后，才移除旧 wrapper、无用 copy/CSS、PersonModal 等保留组件；本分析不授权自动删功能 |
| 保留 | 原站 ID/slug、旧存储读取兼容、API/SQL；已有发布流程 |
| 风险 | 浏览器排序丢失、数据库串用、历史链接失效、部署仍编译旧域名、音频漏同步 |
| 验证 | verify:content、lint、typecheck、test、生产 build；开发管理与生产禁用边界；授权审核与未授权访问；数据库评分/留言/点赞分页；监听器正常/失败；移动播放/线路回退；海报导出 |

最终证明方式：提供一套不同站名、人物/事件、图片、链接、适度不同主题的样例，在无需修改 components/layouts/interaction/renderer 的条件下运行。样例不带真实社区数据，当前站继续用原配置。

只有用户要求发布时才部署：读取 `DEPLOYMENT.md` 的“0. 日常快速发布”，先提交预期 release，再执行 `./scripts/deploy-remote.sh`。私有 SSH 目标仅由本地 `.deploy-target` 管理；不写入架构文档。脚本负责推送、镜像等待、音频增量、精确 SHA、回滚与健康检查。

### 不纳入首轮重构

运行时多租户、任意媒体提供方嵌入、无限可变排名规则、通用表单搭建器、全站国际化平台、SQL 表名大改、重新设计 UI。出现真实需求后另立阶段；不把这些“未来可能需要”变成当前模板化的前置条件。

## 12. Reuse Guide

### 当前代码可以怎样复制（Current Architecture）

目前替换 8 个 JSON 能改掉大部分内容，但还需要处理第 5 节的导航、品牌、海报、域名和 CSS 硬编码。因此**当前尚未达到只改配置就能完整换站**。不要把下面目标指南当作已经可直接执行的现成功能。

### 重构落地后的换站步骤（Target Architecture）

1. **修改 site config。** 设置唯一站点 ID/namespace、站名、简介、公开 URL、语言/时区、品牌清单和能力开关；配置导航/社交/纠错/页脚链接。
2. **替换内容。** 修改 people、timeline-events、videos、home-moments、music、ranking-items、site-copy 和 pages。使用新的稳定 ID，并修正全部引用；同一站更新内容时保留已有主键/slug。
3. **替换素材。** 品牌图改 manifest，人物/事件/封面改 JSON 路径，首页片段改视频/首帧/焦点，音乐改曲库。同步 favicon 和 OG/海报品牌；运行资源校验。
4. **修改 theme。** 只改主题值和主题资源，保留布局和响应式算法。长文案/新字体/不同图比例仍需实际预览。
5. **调整页面区块。** 修改 page.sections 的顺序、内容和启用状态；Journey 内部保持连续路径契约。新业务页不必强行进入 schema。
6. **配置独立运行环境。** 独立数据库/卷、cookie 密钥、监听器房间和只读 token、审核身份、分析 token、媒体域名。build-time 公开 URL 与生产环境一致。换内容不自动迁移旧社区数据。
7. **验证再发布。** 内容校验/类型/Lint/测试/build，预览核心路由与移动端，扫描品牌/链接遗留、海报二维码和存储命名，按该项目发布文档操作。

### 通常应该修改

- `config/`：站点身份、导航、公开媒体/路由策略。
- `content/`：文案、实体数据、页面组成、演示内容、素材引用。
- `content/theme.ts`：视觉主题的值来源。
- `public/` 中的 branding/content/主题资源；音频独立同步。
- 新部署的环境和 CI 公开构建参数（不把密钥写进这些公开内容文件）。

### 通常不应该修改

- `components/`、`layouts/`、`sections/section-renderer.tsx`。
- 搜索、分页、拖放、焦点、轮播/播放恢复、响应式算法。
- schema 的基础字段、安全校验、API、SQL、审核权限。
- 自动生成的 theme CSS（若已启用生成方案）。

例外：新站要求新增模块/新媒体提供方/新布局变体时，才扩展引擎，并增加对应验证与文档。人物/事件主题不变而只换资料不应触发组件修改。

### 关于 `sites/site-a` / `ACTIVE_SITE`

首版默认一份内容目录、一套部署，复制/fork 即可，复杂度最低。如果未来确有并行维护两站需求，再增加 `sites/<id>/` 和构建时选择入口，复用同一套纯 schema/loader。

这时必须同时让内容读取、管理写入、构建校验、静态资产、metadata、媒体线路、存储 namespace、数据库与部署目标使用同一站点选择。不能只对页面 import 切换一个变量。运行时按请求多租户是另一个架构，不包含在本计划内。

## 13. File Responsibility Map

### Current Architecture：真实存在的关键路径

| Path | Purpose | Site-specific / Reusable |
| --- | --- | --- |
| `app/layout.tsx` | 根壳、全局能力、SEO、语言/主题色 | 混合：结构可复用，品牌/主题待抽 |
| `app/page.tsx` | 首页组合与路径起点 | 混合：结构/页面内容 |
| `app/people/**/page.tsx` | 目录、详情与 metadata | 混合：路由可复用，领域展示 |
| `app/ranking/page.tsx`、`app/stats/page.tsx` | 榜单/评分装配 | 可复用领域入口，文案待抽 |
| `app/say/page.tsx`、`app/danmu/**/page.tsx` | 社区模块装配 | 领域入口；站点说明/演示待抽 |
| `app/games/**/page.tsx` | 游戏入口 | 可复用领域入口 |
| `app/calf-note/page.tsx`、`app/privacy/page.tsx` | 说明页面 | 结构可复用，内容专属 |
| `app/manage/**/page.tsx` | 本地维护/线上审核外壳与访问门槛 | 可复用引擎，领域标题待抽 |
| `app/api/v1/**` | 公共交互契约 | 可复用领域引擎 |
| `app/api/manage/**` | 写入/导入/审核接口 | 可复用能力，内容路径待集中 |
| `app/health/route.ts` | 运行/迁移检查 | 引擎 + 部署服务标记 |
| `app/sitemap.ts`、`app/robots.ts` | SEO 路由政策 | 引擎 + 站点路由选择 |
| `app/opengraph-image.tsx`、`app/icon.svg` | 分享图/图标 | 渲染结构可复用，视觉/品牌专属 |
| `app/globals.css` | 全部视觉/响应式 | 当前主题与引擎布局混合 |
| `components/site-*.tsx`、`visitor-banner.tsx` | 全局外壳 | 可复用，部分配置待抽 |
| `components/person-*.tsx`、`timeline-*.tsx` | 人物/行程展示与交互 | 领域复用 + 站点文案/资源 |
| `components/music-player.tsx`、`moment-replay.tsx` | 媒体交互 | 可复用引擎 + 当前策略/文案 |
| `components/ranking-board.tsx`、`*-game.tsx` | 排序/游戏 | 可复用领域引擎 |
| `components/niuren-note-wall.tsx`、`danmu-*.tsx` | 社区展示 | 领域复用 + 当前主题/内容 |
| `components/*-manager.tsx`、`bilibili-importer.tsx` | 内容/审核工具 | 领域引擎/平台适配 |
| `components/icons.tsx`、`json-ld.tsx`、`social-links.tsx` | 小型公共渲染 | 可复用 |
| `content/*.json` | 编辑内容 | Site-specific |
| `content/COPY_GUIDE.md` | 内容编辑指南 | 站点内容结构文档，需同步 |
| `lib/site.ts`、`lib/copy.ts` | 当前配置/文案入口 | 混合入口 |
| `lib/content.ts`、`videos.ts`、`timeline-events.ts`、`home-moments.ts`、`music.ts`、`ranking-items.ts` | schema/读取/解析/关联/校验 | 引擎 + 当前数据源绑定 |
| `lib/types.ts`、各 `*-types.ts` | 内容与 API 类型 | 可复用领域契约 |
| `lib/niuren-note-initial.ts`、`niuren-note-demo.ts` | 演示便利贴 | Site-specific |
| `lib/danmaku.ts` | 静态弹幕配置校验 | 可复用解析 + 当前数据源 |
| `lib/media-sources.ts`、`audio-sources.ts` | 媒体线路与兼容出口 | 混合：域名专属，回退算法可复用 |
| `lib/ranking.ts`、`games.ts`、`search.ts` | 排名/随机/搜索 | 引擎，排名文案/locale 待抽 |
| `lib/ranking-poster.ts`、`game-posters.ts` | Canvas/二维码/复制 | 引擎 + 品牌/主题/URL |
| `lib/format.ts` | 日期格式 | 引擎 + locale 配置 |
| `lib/database.ts`、`runtime-config.ts` | DB/功能运行检查 | 引擎/服务端配置 |
| `lib/*-server.ts` | 评分、访客、评论、便利贴、热榜、审核 | 引擎；不迁移到 content |
| `lib/*-security.ts`、`*-device.ts`、`comment-admin.ts` | 同源、频控、匿名身份、审核身份 | 引擎；只隔离站点配置 |
| `lib/*-validation.ts` | 投稿规则 | 可复用领域安全契约 |
| `lib/danmu/*` | 上游协议、查询、范围、过滤 | 服务端平台/领域适配 |
| `lib/local-image-storage.ts` | 资源写入和路径约束 | 引擎 + 存储策略 |
| `lib/comment-feed.ts`、`visitor-client.ts` | 客户端可复用 feed/计数访问 | 引擎 |
| `public/images/**`、`public/videos/home/**`、`public/audio/**` | 品牌、主题、业务资源 | Site-specific，通用控制图标不在此混入 |
| `scripts/verify-content.mjs` | 构建资源/引用检查 | 引擎 + 当前目录入口 |
| `tests/**`、`vitest.config.ts` | 行为回归 | 引擎测试 + 当前站 fixture 混合 |
| `next.config.ts` | standalone、CSP、安全头、构建配置 | 引擎 + 域名/开发来源部署设置 |
| `.github/workflows/ci.yml`、`Dockerfile`、`compose.yaml` | 校验、镜像、运行环境 | 部署引擎 + 当前站参数 |
| `deploy/nginx/**`、`deploy/postgres/**` | 代理/限流/数据结构 | 部署与领域引擎；保持迁移兼容 |
| `scripts/deploy-remote.sh`、`DEPLOYMENT.md` | 既有发布与回滚工作流 | 部署引擎，按仓库规则使用 |
| `.deploy-target` | 私有 SSH 目标 | 私有部署配置，不公开/不提交 |
| `README.md`、`implement.md`、`AGENTS.md` | 用法、历史范围、工作规则 | 项目文档，非运行时配置 |
| `SITE_ARCHITECTURE.md` | 当前/目标架构与复用指南 | 长期架构文档 |

### Target Architecture：计划新增的职责

| Path | Purpose | Site-specific / Reusable |
| --- | --- | --- |
| `config/site.ts`、`navigation.ts`、`media.ts` | 当前站公开配置 | Site-specific |
| `config/routes.ts` | 路由定义/生成 helper | 可复用规则 + 站点路由选择 |
| `content/pages/*`、`demo/*`、`assets.ts`、`theme.ts` | 页面/演示/资源/主题值 | Site-specific |
| `layouts/*`、`components/ui/*`、`sections/*` | 布局、基础 UI、渲染器 | Reusable |
| `lib/schemas/*`、`lib/content/*` | 内容契约与加载关联 | Reusable；数据源由单一入口注入 |
| `styles/base.css`、`layout.css`、`components/*` | 结构、交互状态、响应式 | Reusable |
| `styles/tokens.css` | 语义契约/当前主题值桥接 | Reusable 契约；生成值来自站点 theme |

## 14. 文档维护与实施状态

| 阶段 | 状态 |
| --- | --- |
| 当前项目扫描、组件/路由/内容/耦合分析 | 已完成 |
| 本文与初始自动化检查基线 | 已完成 |
| Phase 1–5 代码重构 | 未开始 |
| 模板换站示例、浏览器回归、生产验收 | 未执行 |
| 发布 | 本轮未请求、未执行 |

每次后续实施应在同一变更中同步：真实目录、组件引用、schema 字段及默认值、theme 来源、资源/编辑路径、迁移状态、验证结果、复用步骤。新增目标若未落地，仍放 Target Architecture；完成后更新 Current Architecture，不能只把旧计划留在文件里。

长期判断标准：**替换站点内容需要编辑该文件，则它应属于 config/content/assets/theme；文件负责渲染、布局、交互、响应式、协议或安全，则属于引擎。** 领域模型本身可以复用，“人物/事件/评分”不等于“当前人物/当前事件/当前评分文案”。
