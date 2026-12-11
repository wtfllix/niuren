# Code Map

面向 coding agent 的项目导航。这里记录稳定的入口、归属和数据流，不记录行号或临时实现细节。

## Project Structure

- `app/`: Next.js 16 App Router 页面、布局、元数据和 Route Handlers。
- `components/`: 前台交互组件、弹窗、管理台组件；带 `"use client"` 的文件通常是交互入口。
- `lib/`: 内容 loader、类型、客户端 API 封装、认证、数据库访问和服务端业务逻辑。
- `content/`: 经过 `lib/*` schema 校验的 JSON 内容源。
- `public/`: 图片、视频、音频和静态素材。
- `deploy/postgres/`: PostgreSQL 迁移，当前按 `001` 到 `043` 递增。
- `scripts/`: 内容校验、UI 检查和远程发布脚本。
- `tests/`: Vitest 测试；`package.json` 的 `build` 还会执行内容校验和 typecheck。
- `next.config.ts`: standalone 构建、安全响应头和媒体 CSP；没有 `middleware` 或 `proxy` 文件。

## Page Map

| User-facing route | Page entry | Primary component/data |
| --- | --- | --- |
| 主站 Brand V1 共享主题 | `app/layout.tsx` + `components/site-shell.tsx` | `app/brand-v1.css`：Cream/Sage/Forest/Honey tokens（2026-11 起为 Honey Meadow 暖色，见 `docs/BRAND_V1_HONEY_MEADOW_V1.md`）、共享 Header 底板、导航、签到、头像、Dropdown（Cream Floating 子菜单见 `docs/BRAND_V1_HONEY_MEADOW_NAV_MENU_V1.md`）、音乐材质与页面 Banner/内容容器；`SiteShell` 对除管理后台和独立工作台外的页面写入 `data-niu-brand="v1"`；字体 `app/home-brand-fonts.css` 全局加载；验收 `scripts/check-brand-multipage-ui.mjs` / `docs/BRAND_V1_MULTIPAGE_V1.md` |
| 移动端 Header / Section Banner 收敛 V2 | `app/brand-v1.css` 移动端媒体查询、`components/site-navigation.tsx` | ≤430px 两行导航、Logo/人数/签到合并行，320 首页右侧纵向两枚；761–1239px 收紧 padding/行距与 Logo；Section Banner 降为轻接触；移动菜单滚动锁与焦点恢复；验收 `scripts/check-brand-mobile-layout-v2.mjs` / `docs/BRAND_V1_MOBILE_V2.md` |
| 首页、时间线、首页精选 | `app/page.tsx` | Dashboard 模块 `components/home/{home-account-context,home-welcome-card,home-quick-links,home-dynamics-card,home-honors-card,home-weekly-pick-card,home-meadow-transition}.tsx` + `components/moment-replay.tsx`, `components/timeline-time-machine.tsx`, `components/home-cinema-strip.tsx`, `components/timeline-explorer.tsx`, `components/timeline-event-modal.tsx`, `components/timeline-journey-traveler.tsx`; `lib/home-moments.ts`, `lib/timeline-events.ts`, `lib/weekly-pick.ts` + `/api/v1/weekly-pick`; 首页专属内容样式 `app/home-brand.css`（`SiteShell` 仅在首页额外写入 `data-niu-home`），字体子集 `app/home-brand-fonts.css` + `public/fonts/island-home/`（`npm run fonts:home` → `scripts/build-home-fonts.mjs`），验收 `scripts/check-home-dashboard-ui.mjs`、`scripts/check-brand-home-migration.mjs` / `docs/BRAND_V1_HOME_MIGRATION_V1.md`；Header 底板与音乐按钮专项 `scripts/check-brand-header-music-ui.mjs` / `docs/BRAND_V1_HEADER_MUSIC_V1.md` |
| Journey 户外章节 | `app/journey/page.tsx` | Journey V2 frontend: `components/journey/journey-stage.tsx`、`journey-scene.tsx`、`journey-event-archive.tsx`、`journey-filmstrip.tsx`、`journey-chapter-directory.tsx`、`journey-travel-track.tsx`、`journey-video-list.tsx`、`journey-thumbnail.tsx`; styling `app/journey/journey.css`; `lib/journey-helpers.ts`; main admin fields are adapted by `lib/journey-artworks.ts` into the Journey V2 artwork map; shared corner assets `public/images/journey/shared/` |
| 融合风视觉实验 / 轻 3D 与手绘 | `app/design-lab/page.tsx` | `components/design-lab/design-lab.tsx`、局部 `design-lab.module.css`；复用 `PersonCard`、品牌变量与官方牛崽，Rough.js 客户端绘制；全部模拟交互，`SiteShell` 和 `AnnouncementPrompt` 排除此路径；验收 `scripts/check-design-lab-ui.mjs`，说明 `docs/DESIGN_LAB_V1.md` |
| 品牌视觉组件样板间 V1 | `app/design-lab/brand-v1/page.tsx` | `components/design-lab/brand-v1/showroom.tsx`；框架无关 `tokens.css`、`primitives.tsx` / `primitives.module.css` 与局部页面样式；复用 `AccountDialog`、`CompanionToastQueue`；Current/Brand、深度与减少动画，仅本地模拟；验收 `scripts/check-brand-showroom-ui.mjs`，说明 `docs/BRAND_SHOWROOM_V1.md`；局部字体对照 `typography-study.tsx` / `typography.module.css`，按需本地字体 `island-fonts.ts` → `public/design-lab/fonts/island-v1/`，专项 `scripts/check-design-lab-typography-ui.mjs` / `docs/DESIGN_LAB_TYPOGRAPHY_V1.md`；07 真实流程 `day-experience.tsx`、`day-dropdown.tsx`、`use-day-toast.ts`，默认 Island（`?typography=current` 保留基线），最终验收 `scripts/check-design-lab-day-ui.mjs` / `docs/DESIGN_LAB_FINAL_ACCEPTANCE_V1.md` |
| 我的账号 | `app/account/page.tsx` | `components/account-controls.tsx`; `components/account-passport.tsx`, `components/account-avatar-editor.tsx`, `components/account-honor-library-dialog.tsx`; `app/account.css`；Brand V1 控件材质在 `app/brand-v1.css`（`[data-niu-brand]`，弹窗由 `<dialog>` 自带作用域，见 `docs/BRAND_V1_ACCOUNT_CONTROLS_V1.md`） |
| 牛棚社区跳转 / 主站账号登录桥接 | `app/community/page.tsx` | `components/community-login.tsx` 复用主站邮箱登录；`components/site-navigation.tsx` 读取 `/api/community/status`，在社区部署验收就绪后显示入口；`app/api/community/{authorize,session,status}/route.ts`、`lib/community-sso.ts`；`deploy/nginx/community-locations.conf` 与 installer；独立构建 `scripts/prepare-community.mjs`、发布镜像 `.github/workflows/ci.yml`、运行配置 `deploy/community/compose.production.yaml`，说明 `docs/COMMUNITY.md` |
| 社区推荐信息流 / 小内容池混排 | 社区 `/explore`、`GET /api/posts?category=recommend` | `deploy/community/apply-recommendation.mjs` 经准备脚本注入帖子列表 API 与 `WaterfallFlow.vue`；`recommendation.cjs` 全量候选、热度衰减和快照分页，`recommendation-client.js` 浏览器近期曝光/阅读记录；说明 `docs/COMMUNITY_RECOMMENDATION.md`；测试 `test:community-recommendation{,-contract,-ui}` |
| 社区本地媒体与 OSS 迁移 | 社区 `/api/files/:kind/:filename` | `deploy/community/media.cjs` 接管上传与读取，`image-processing.cjs` 统一头像/帖子解码与 WebP 处理、480px 缩略图，`apply-images.mjs` 注入用途与展示并锁定 Sharp 依赖；MySQL `media.sql`、CLI `media-cli.cjs`、下线保留 `media-cleanup.cjs`、一致性备份 `backup.sh`；说明 `docs/COMMUNITY_MEDIA.md`；独立于主站音视频清单 |
| 社区图文机审与自动发布 | 社区投稿与后台“笔记审核” | `deploy/community/apply-moderation.mjs` 经准备脚本注入投稿事务、统一人工/机审发布、后台状态；`moderation.cjs` 持久化任务/版本校验/租约重试，`moderation-client.cjs` 阿里云国际站 RPC，`moderation.sql` 建表；`ModerationStatus.vue`；默认关闭，配置说明 `docs/COMMUNITY_MODERATION.md`，回归 `tests/community-moderation.test.mjs` |
| 社区统一帖子发布 / V1-A 安全基础 | 社区用户投稿、管理帖子 CRUD 与审核 | `deploy/community/apply-publication.mjs` 经准备脚本迁移路由；`publication.cjs`、`publication-runtime.cjs` 统一身份/校验/事务/版本/幂等/审核，`comment-review.cjs` 管理评论审核计数；`migrate.cjs` + `migrations/` 在 `publication-start.cjs` 启动前执行；`media.cjs` 登记归属，`moderation.cjs` 共用发布审计；交付 `docs/COMMUNITY_V1A.md`，加固方案 `docs/COMMUNITY_ADMIN_HARDENING_PLAN.md`，回归 `npm run test:community-v1a` 与 `scripts/check-community-publication.mjs` |
| 官方机器人 / 直接发布管理 | `/admin/bots`、`/admin/bot-drafts`，主页与帖子官方标识 | `deploy/community/apply-bots.mjs` 注入现有 AdminLayout、CrudTable 和前台标识；`bots-ui/` 提供基础页面，后台最终页面由 `admin-ui/views/admin/bots/` 覆盖；机器人编辑使用 `AdminDrawer` 的 modal 变体，基本资料 / Workflow / 发布记录 / 外部提交四标签与固定页脚；全局暂停在账号列表页；`bots.cjs`、`bots-runtime.cjs` 只允许主站桥接管理员，`bot-authority.cjs` 以进程内事务能力接入 V1-A `publication.cjs`；`moderation.cjs` 共用帖子发布与文件完整性校验，迁移 `migrations/003-bots.sql` 与 `007-bot-direct-publication.sql`；交付 `docs/COMMUNITY_V1B.md`，`tests/community-bots.test.mjs`、`scripts/check-community-bots.mjs` 验证。默认全局暂停、账号停用，不签发机器人 JWT；启用后保存即发布，无需机审或人工审批 |
| 机器人外部内容 / n8n API | `/admin/bots`、`/admin/bot-drafts`、`POST /api/internal/bot-content`、`POST /api/internal/bot-media` | `apply-bots.mjs` 注入原后台和内部 API；`bots.cjs` 管理模式 Workflow、API Key、媒体授权和外部请求；`bot-ingress.cjs` 校验 Workflow/机器人映射、nonce、幂等键并在同一事务保存内容记录、直接发布，返回 post_id；`bot-ingress-runtime.cjs` 提供限流、请求大小、Bearer Key 和图片格式/归属校验。迁移 `005-bot-ingress.sql` 新增 Workflow、外部请求幂等和 nonce 表；不运行内部定时 Runner，机器人跳过机审/人工审批，普通用户仍走原审核；共用 `publication.cjs` 与 `moderation.cjs` 的发布事务。交付 `docs/COMMUNITY_V1C.md`，测试 `tests/community-bot-ingress.test.mjs` 与 `scripts/community-bot-ingress-checks.mjs` |
| 社区首次进入完善资料 | 社区根组件 `App.vue` | `deploy/community/ProfileSetup.vue` 由 `scripts/prepare-community.mjs` 注入 Vue 根组件；复用社区上传、个人资料接口；`bridge.cjs` 的 `/api/niuren/profile-setup` 与 `bridge.sql` 的完成记录保存跳过/已设置状态；浏览器验收 `scripts/check-community-profile-ui.mjs` |
| 社区文明须知与首次确认 | 社区 `/civility`、首次进入弹窗、发布页提醒 | `deploy/community/CivilityNotice.vue`、`CivilitySetup.vue`、`civility-content.js` 经 `apply-civility.mjs` 注入；入口在“更多”菜单和关于页；`bridge.cjs` 的 `/api/niuren/civility` 与 `bridge.sql` 的 `niuren_civility_ack` 按账号和版本记录确认；说明 `docs/COMMUNITY_CIVILITY.md` |
| 主站账号关联社区管理权限 | 社区 `/admin/login` 与 `/api/niuren/admin-session` | `deploy/community/admin-bridge.cjs` 经 `bridge.cjs` 接入，私有 `COMMUNITY_ADMIN_MAIN_IDS` 仅授权不可变主站 ID；`scripts/deploy-community.mjs` 经 `community-private-config.mjs` 从本机忽略配置同步白名单与机审/IP 功能配置，`release.py` 校验运行时清单、机审开关及账号映射；`AdminSsoLogin.vue`、`bootstrap.js` 处理管理回跳及令牌归属；说明 `docs/COMMUNITY_ADMIN.md`，测试 `tests/community-admin-bridge.test.mjs`、`tests/community-private-config.test.mjs`、`scripts/check-community-admin-ui.mjs` |
| 小牛书品牌与资源适配 | 生成的社区 Vue/Express 源码 | `deploy/community/brand/apply.mjs`、`copy-map.json`、模板与 `assets/` 经 `scripts/prepare-community.mjs` 应用；素材工具 `scripts/build-community-brand-assets.mjs`；检查 `scripts/check-community-brand{,-ui}.mjs`；审计与交付 `docs/COMMUNITY_BRAND_V1{_AUDIT,}.md` |
| 社区后台 UI 与交互改版 | `/admin/*` 的共享表格、表单、抽屉、用户/笔记编辑页 | `deploy/community/admin-ui/` 经 `deploy/community/apply-admin-ui.mjs` 注入；`scripts/prepare-community.mjs` 调用；`CrudTable`、`FormModal`（宽弹窗标签页）、`AdminConfirmDialog`、`AdminDrawer`、`PostPreviewDrawer`；帖子管理/审核、评论审核与机器人草稿通过 `AdminPostPreview.vue` 共用前台 `DetailCard.vue`，`apply-admin-preview.mjs` 注入默认关闭的只读模式；说明 `docs/COMMUNITY_ADMIN_UI_V2.md`，回归 `tests/community-admin-ui.test.mjs` 与 `scripts/check-community-admin-ui.mjs` |
| 社区正文 B 站视频卡片 | 投稿页“添加 B 站视频”、帖子正文 | `deploy/community/apply-bilibili.mjs` 注入 `BilibiliInsert.vue`、`BilibiliCard.vue` 与 `bilibili-links.js`；`apply-bilibili-editor.mjs`、`bilibili-editor.js`、`BilibiliEditorCard.vue` 接入编辑器内卡片和替换/删除操作，保存与复制仍使用普通链接；`bilibili.cjs` 提供 `/api/bilibili/video` 元数据代理、短链解析及缓存；说明 `docs/COMMUNITY_BILIBILI.md` |
| 社区移动端刷新悬浮控件 / 底部导航 | 社区 `FloatingBtn.vue` 与 `LayoutFooter.vue` | `deploy/community/brand/apply.mjs` 注入组件样式，`brand/mobile-layout.css` 统一导航高度和安全区；全局悬浮源码文字已移除，关于页以纯文本展示当前版本源码地址；回归 `scripts/check-community-mobile-layout.mjs`，范围与设备验证限制 `docs/COMMUNITY_MOBILE_LAYOUT.md` |
| 牛棚语音、号码分享入口 | `app/kook/page.tsx`, `app/kook/[code]/page.tsx` | `components/voice-room.tsx`; `app/voice/voice.css`; `lib/voice/*` |
| 牛棚语音管理 | `app/manage/voice/page.tsx` | `components/voice-manager.tsx`; `app/manage/voice/voice-manager.css`; `/api/manage/voice` |
| 牛棚放映厅（直播切片收藏馆） | `app/cinema/page.tsx`, `app/cinema/game/[slug]/page.tsx` | `components/cinema/cinema-home.tsx`, `cinema-game-detail.tsx`, `cinema-clip-card.tsx`, `cinema-game-card.tsx`, `cinema-submission-composer.tsx`, `components/home-cinema-strip.tsx`; `app/cinema/cinema.css`; `lib/cinema/*`; 只读封面 `/api/cinema-covers/[file]`; 用户投稿 `POST /api/v1/cinema/submissions`; 后台 `/manage/cinema` -> `components/cinema-manager.tsx` -> `/api/manage/cinema/*` + `/api/manage/cinema/submissions/*`; 迁移 `044-cinema.sql`, `046-cinema-submissions.sql`; Nginx `deploy/nginx/cinema-locations.conf`; 说明 `docs/CINEMA_SUBMISSIONS.md` |
| 直播助手使用指南 | `app/account/live-checkin-guide/page.tsx` | 渲染 `docs/LIVE_CHECKIN_USER_GUIDE.md`；样式 `app/account/live-checkin-guide/guide.css`；`script.user.js/route.ts` 提供当前油猴脚本下载 |
| 嘉宾目录 | `app/people/page.tsx` | `components/people-directory.tsx`, `components/person-card.tsx`; `lib/content.ts` |
| 嘉宾详情 / 人物页 | `app/people/[slug]/page.tsx` | 页面自身 + `components/person-comments.tsx`, `components/rating-widget.tsx`, `components/social-links.tsx`; `lib/content.ts`, `lib/videos.ts` |
| 想对牛人说 / 便利贴 | `app/say/page.tsx` | `components/niuren-note-wall.tsx`; `lib/niuren-note-*` |
| 牛崽地图 / 省份占位页 | `app/map/page.tsx`, `app/map/[slug]/page.tsx` | `components/niuzai-map/map-experience.tsx`, `china-map.tsx`, `location-modal.tsx`, `province-detail.tsx`; `data/niuzai-map/china-paths.ts`, `location-options.ts`; 地图样式位于 `app/map/map.css` |
| 弹幕现场 | `app/danmu/page.tsx` | `components/danmu-dashboard.tsx`, `components/danmaku-wall.tsx`; `lib/danmu/*`, `app/api/v1/danmu/*` |
| 直播伴侣 | `app/companion/page.tsx` | `components/companion/companion-experience.tsx`、`companion-profile.tsx`、`companion-danmu-section.tsx`；亮暗主题与首屏初始化 `companion-theme-scope.tsx`、`companion-theme.ts`，配色变量 `app/companion/companion.css`；底部 active/sleep 两态插画 `companion-cow.tsx`、`use-cow-companion.ts`，共用类型 `lib/companions/types.ts`；默认 active 使用 `public/companion/cow/active.png`，sleep 用原图；开发环境 `?preview=1` 使用 `companion-demo.tsx` 的模拟数据免登录预览，初始不请求 API 或启动真实会话；右上角商店入口复用正式商店，点击后读取真实 Catalog；独立窄屏工具 |
| 虎牙直播嵌入测试 | `app/test/huya/page.tsx` | 页面自身；样式 `app/test/huya/huya.module.css`；`next.config.ts` 仅为此页放行虎牙 iframe |
| 弹幕热榜 | `app/danmu/hot/page.tsx` | `components/danmu-hot-board.tsx`; `lib/danmu-hot-server.ts`, `lib/danmu-hot-types.ts` |
| 主播移动实时工作台 | `app/danmu/studio/page.tsx` | `components/streamer-console.tsx`; `lib/danmu/studio-*`; `/api/v1/danmu/studio/stream`, `/api/v1/danmu/studio/bootstrap` |
| 主播工作台本地演示 | `app/danmu/studio/demo/page.tsx` | `components/streamer-console.tsx`, `lib/danmu/studio-demo.ts`; 操作说明 `docs/STUDIO_DEMO.md` |
| PUBG 艾伦格、泰戈与米拉玛密室地图 | `app/pubg/page.tsx` | `components/pubg-tool.tsx`; `data/pubg/*-secret-rooms.ts`; `public/images/pubg/erangel-map.webp`（[PUBG 官方底图](https://github.com/pubg/api-assets/blob/master/Assets/Maps/Erangel_Main_High_Res.png)）、`taego-map.png`、`miramar-map.webp`（[PUBG 官方底图](https://github.com/pubg/api-assets/blob/master/Assets/Maps/Miramar_Main_Low_Res.png)）；地图样式位于 `app/globals.css` |
| PUBG 迫击炮测距（首页 / 地图页） | `components/pubg-tool.tsx` 侧栏 -> `/pubg/rangefinder` | `next.config.ts` 跳转到 `public/pubg/rangefinder/index.html`；独立 Vue 静态产物，地图使用 hash 路由；中文界面、首页卡片栅格、使用帮助与缩放工具组改在 `scripts/pubg-rangefinder/src/`（整文件覆盖上游同名文件），重建 `scripts/build-pubg-rangefinder.mjs`，来源与部署说明 `docs/PUBG_RANGEFINDER.md`；UI 回归 `scripts/check-pubg-rangefinder-ui.mjs`（`npm run test:pubg-rangefinder-ui`） |
| 夯拉榜 / 排行榜 | `app/ranking/page.tsx` | `components/ranking-board.tsx`; `lib/ranking-items.ts`, `lib/visitor-client.ts` |
| 评分统计 | `app/stats/page.tsx` | `components/rating-stats.tsx`, `components/timeline-event-modal.tsx`; `lib/rating-*`, `lib/event-rating-server.ts` |
| 上海冠军赛小组赛竞猜 | `app/games/shanghai-2026-group/page.tsx` | `components/shanghai-prediction.tsx`, `components/shanghai-prediction-summary.tsx`; `lib/shanghai-prediction-server.ts`, `lib/prediction-scoring.ts` |
| 上海冠军赛淘汰赛竞猜 | `app/games/shanghai-2026-playoffs/page.tsx` | `components/shanghai-playoff-prediction.tsx`, `components/shanghai-prediction-shared.tsx`; `lib/shanghai-playoff-bracket.ts`, `lib/shanghai-playoff-server.ts` |
| 盲排小游戏 | `app/games/blind/page.tsx` | `components/blind-ranking-game.tsx`, `components/game-share-dialog.tsx`; `lib/games.ts`, `lib/game-posters.ts` |
| 合成大牛崽原型 | `app/games/merge-calf/page.tsx` | `components/merge-calf/merge-calf-game.tsx`、局部 `merge-calf.module.css` 三栏游乐场外壳；`game-panels.tsx` 登录账号最高分排行榜（Top 20 与我的最佳）/历史进化图鉴，`game-music.tsx` 三首氛围音乐与网易云互斥切换（歌单 `browser/music-config.ts`、播放生命周期 `browser/ambient-playlist.ts`，默认20%音量，点击开始播放氛围音乐，网易云仅手动启用），窄屏底部面板暂停并需手动继续；`lib/merge-calf/core/profiles.ts` A/B/C/D 尺寸与生成权重（默认B），`core/` 规则与输入记录、`physics/matter-adapter.ts` 固定步物理与碰撞/合成事件、`browser/sound.ts` 独立碰撞/合成/炸弹音效与生命周期（素材 `public/games/merge-calf/audio/watermelon-842a85f/`，规则面板独立开关），`core/combo.ts` 按真实单调时间维护1500ms连击和固定101槽统计，`GameSession.merge()` 是唯一累计入口并驱动画面与2/4/6/8档语音，素材 `public/games/merge-calf/audio/combo-v1/`，处理脚本 `scripts/export-merge-calf-combo-audio.mjs`，真实浏览器播放验收 `scripts/check-merge-calf-combo-sound-ui.mjs`、`browser/effects.ts` 碰撞挤压/弹出/粒子/连击/浮字/清除反馈、`browser/combo-layout.ts` 连击图片排版、`browser/sprites.ts` 素材加载、`browser/` 生命周期/绘制/输入；炸弹装填/队列状态在 `core/session.ts`，首次触牛崽/地面引爆及安全边界删除在 `physics/matter-adapter.ts`，炸弹预览/实体绘制在 `browser/renderer.ts`，连击由同一特效实例绘制到非交互视口叠加画布，以棋盘容器中心定位；连击/光圈/星星素材在 `public/images/games/merge-calf/effects/combo-v1/`；互动菜单入口 `/games/merge-calf`，页面使用独立玩具箱UI；对局结束自动向 `/api/v1/merge-calf/scores` 提交成绩（`lib/merge-calf/score-server.ts`、迁移 `042-merge-calf-scores.sql` + `043-merge-calf-score-integrity.sql`，服务端按种子生成序列和合成/清除/购买账本校验，以账号/规则组/版本保存个人最佳，`merge_calf_score_submissions` 按对局UUID去重并在 `result.analytics` 保存每局连击分布；结构检查 `lib/merge-calf/schema.ts` / `deploy/check-merge-calf-schema.sql`，Nginx 精确路由 `deploy/nginx/merge-calf-locations.conf` 及同目录 installer，发布探针 `deploy/check-merge-calf-api.py`），榜单读取 `/api/v1/merge-calf/leaderboard`；`browser/score-outbox.ts` 持久化未完成提交，`browser/score-sync.ts` 管理账号绑定/补传/退避，`AccountLoginDialog` 支持游戏内登录成功回调；浏览器全链路验收 `scripts/check-merge-calf-scores-ui.mjs` 自建临时库及开发服务，未登录成绩先暂存；无奖励 |
| 欺负一头牛 / 牛棚夏夜小游戏 | `/games/swing` -> `public/games/swing/index.html` | 独立全屏静态页；`game.js` 交互与绘制、`automatic.js` 自动甩随机变速、`physics.js` 绳约束、`audio.js` 人声；`style.css` 界面；`assets/` 横竖背景、首页头像衍生图和用户录音数据。跳转在 `next.config.ts`；来源说明 `docs/SWING_GAME.md` |
| 赛程/淘汰赛小游戏 | `app/games/bracket/page.tsx` | `components/bracket-game.tsx`, `components/game-share-dialog.tsx`; `lib/games.ts`, `lib/game-posters.ts` |
| 小牛留言页 | `app/calf-note/page.tsx` | 页面自身；文字来自 `lib/copy.ts` / `content/site-copy.json` |
| 隐私页 | `app/privacy/page.tsx` | 页面自身；`lib/copy.ts` |

全局布局入口是 `app/layout.tsx`，固定包含 `SiteHeader`、`SiteFooter`、`SiteDoodles`、`MusicPlayer` 和 Cloudflare Analytics。`SiteShell` 为除管理后台（`/manage`）与独立工作台（`/design-lab`、`/companion`、`/games/merge-calf`、`/danmu/studio`）外的主站页面 Header 容器、`<main>` 与音乐播放器容器标注 `data-niu-brand="v1"`，共享 `app/brand-v1.css`；正式首页额外标注 `data-niu-home` 以启用 `app/home-brand.css` 的轮播与时间轴专属样式。`SiteShell` 在 `/games/merge-calf` 精确隐藏 Header/Footer/背景装饰/音乐，游戏 CSS Module 自有背景与配色，其他路径外壳不变。对应组件为 `components/site-header.tsx`、`site-navigation.tsx`、`site-footer.tsx`、`site-doodles.tsx`、`music-player.tsx`、`cloudflare-analytics.tsx`；全局样式在 `app/globals.css`。

## Feature Map

### Website voice codes and sessions

- 线上语音代理：`deploy/nginx/voice-locations.conf` 精确限定允许写入的语音接口；`install-voice-locations.py` 备份现有站点配置、安装独立 snippet、nginx -t 后 reload；仅显式语音发布时由 `scripts/deploy-remote.sh` 调用。

- 产品入口 `/kook`、辅助分享 `/kook/[code]` -> `components/voice-room.tsx`，样式 `app/voice/voice.css`；受限测试阶段通过 `/kook` 直接访问，全站导航保持原样。 客户端邀请交接由 `components/voice-client-handoff.tsx` / `lib/voice/handoff.ts` 负责；准备完成后显式点击客户端链接，支持手动复制备用邀请。
- API：`app/api/voice/route.ts`（本人状态/匿名创建）、`query/route.ts`（统一查询）、`fixed/route.ts`（登录领取）、`[code]/route.ts`（房主设置/关闭）；`app/kook/join/[code]/route.ts` 服务端验证后跳转频道 Invite；`app/voice/*` 兼容旧入口，路径集中在 `lib/voice/paths.ts`。
- 服务端：`lib/voice/web.ts`（网站认证/HttpOnly 管理 Cookie）、`service.ts`（生命周期/补偿/权限）、`repository.ts`（pg 事务与 advisory locks）、`rate-limits.ts`、`secrets.ts`、`config.ts`、`permissions.ts`、`types.ts`。
- 后台 `/manage/voice` -> `components/voice-manager.tsx` -> `/api/manage/voice` -> 当前语音、固定号码、特殊号码及审计；复用 `getCommentAdminIdentity`。
- Worker：`lib/voice/worker.ts` -> `events.ts`（joined/exited/deleted）-> service reconcile/cleanup；复用 `lib/kook/client.ts` / `websocket.ts` / `logger.ts`，只连接 WebSocket。
- 两层模型：`deploy/postgres/034-voice-codes-and-sessions.sql` 的 `voice_codes` / `voice_sessions`，以及 worker checkpoint/dedupe/rate/audit 表；数据库池复用 `lib/database-pool.ts`，共享锁 `lib/database-locks.ts`。
- 构建 `tsconfig.voice.json` / `npm run voice:worker:build`，运行 `voice:worker:start`；Compose `voice` profile；测试 `tests/voice/*`、`scripts/check-voice-ui.mjs`。
- 审计与运行/验收/交付：`docs/voice/AUDIT.md`、`V1.md`、`SMOKE_TEST.md`、`DELIVERY.md`。生产默认关闭，隐私与 PC/移动端 Invite 验收未完成时保持关闭。

### Companion figurine store

- 独立小窗下载：`components/companion/companion-desktop-launcher.tsx` 同时接入工作区弹幕标题栏和未登录页；下载 `public/companion/niu123-companion-windows.zip`，包含 Windows `.lnk` 和说明。`scripts/build-companion-shortcut.py` 可重复生成压缩包，快捷方式通过 Windows App Paths 查找 Chrome，以 `--app` 和 `--window-size=360,900` 打开正式 `/companion`。
- 前台仍在 `/companion`：`companion-experience.tsx` -> `components/companion/companion-store.tsx`；状态卡 `companion-profile.tsx` 的右上角操作区（ShoppingBag → 主题按钮），清醒/休眠仍由 `use-cow-companion.ts` 的 30 秒无操作计时决定，鼠标/键盘/触摸/滚动及页面恢复重置计时。商品展示容器 `companion-product-image.tsx` 与实际陪伴舞台分离；共用 `app/companion/companion.css` 主题变量。
- Catalog 统一入口 `lib/companions/catalog.ts` / `schema.ts`，种子 `data/companions/{catalog,categories}.json`；运行时 `COMPANION_DATA_DIR` 下原子更新 JSON，默认 `.local/companion-store`。`assets.store` 是商品图；`active/sleep` 是舞台插画；读取旧 Catalog 时仅在 `schema.ts` 归一化 `active > work`（work 是旧清醒图字段；idle 图不用于舞台，缺清醒图时回退内置 active），API/React 不暴露旧字段。
- API `/api/v1/companion/store`、`store/purchase`、`store/equip` -> `lib/companions/service.ts`、`repository.ts`；复用现有积分余额与 `companion_points_ledger`，迁移 `deploy/postgres/037-companion-store.sql` 添加 ownership、当前装备和流水 metadata。
- Manage `/manage/companions` -> `companion-manager.tsx` -> `/api/manage/companions`、`/api/manage/companions/assets`；复用 `getCommentAdminIdentity`，编辑、发布、归档、分类禁用和分页购买记录。素材上传/发布检查 `lib/companions/assets.ts`：只上传 store/active/sleep；旧 idle/work hash 文件继续可读。状态模型与兼容边界见 `docs/companions/STATE_MODEL.md`。
- 素材持久卷 `companion-store-data:/app/companion-data`；安全栅格图路由 `/api/companion-assets/[id]/[file]`，hash 文件名。发布脚本执行 037 迁移并安装 `deploy/nginx/companion-store-locations.conf`；保留管理数据，不用 seed 覆盖运行时 JSON。交付与人工素材配置见 `docs/companions/STORE_V1.md`。
- 测试 `tests/companion-store-catalog.test.ts`、`tests/companion.integration.test.ts` 商店段落、`scripts/check-companion-store-ui.mjs`；`npm run test:companion-store-ui`。
- 互动奖励规则 `lib/interaction-rewards.ts`；同事务发奖 `lib/interaction-reward-server.ts` -> 原钱包/流水。网页与直播打卡经 `account-checkin-server.ts`，活动评分/留言经各自 server；首次便利贴 `/api/v1/notes` → `niuren-note-server.ts` 使用 `niuren_note/first` 每账号终身 20 分；`interaction-device.ts` 仅向写事务传服务端 session。统一 lifecycle → stats → 业务锁 → ledger；旧评分修改不自动补奖。
- 全站积分提示 `app/layout.tsx` -> 共用 `CompanionToastProvider` / `components/point-feedback.tsx`；各写入口前端调用 `lib/point-feedback.ts`，只消费实际新增的 rewardId。伴侣自动打卡保留原卡片 Toast，其他页面与历史补发使用全局视口；`point-feedback.ts` 余额事件只读刷新伴侣钱包。
- 补发通知 `/api/account/point-notifications` GET/POST -> `lib/point-notification-server.ts`，仅本人未读查询/幂等已读；迁移 `038-interaction-rewards.sql` 创建提交凭据和通知表，接入 Compose/发布脚本，仅建结构、不发积分。039 扩展便利贴凭据来源并允许无活动目标；Nginx 规则随 companion-store snippet 安装。
- 互动设计/实现记录 `docs/companions/INTERACTION_POINTS_DESIGN.md`；独立历史补发工具 `scripts/sql/interaction-points/`（00 结构、20 只读预览、30 显式补发、40 核对、50 准备通知），均不接入自动发放。SQL 主体已在隔离 PostgreSQL 测试，不代表生产执行；`tests/interaction-rewards*.test.ts`、`scripts/check-interaction-points-ui.mjs` 覆盖奖励、通知和反馈。

### Retired KOOK private voice rooms

- 旧 Card Worker、房间服务、独立构建/测试入口及对应文档已移除，不再参与部署。当前 Voice Worker 仅复用 `lib/kook/client.ts`、`websocket.ts`、`logger.ts` 和 `permissions.ts`。
- `deploy/postgres/033-kook-private-voice-rooms.sql` 仅保留为历史数据库变更记录，不属于当前 Compose 初始化或发布迁移入口。

### Account, authentication, and profile

Purpose: 邮箱 OTP 登录、匿名互动数据迁移、账号资料和账号内容管理。

Routes:

- `/account` -> `app/account/page.tsx`
- `/account/live-checkin-guide` -> 公开指南页面，入口位于 `components/account-live-checkin.tsx` 标题右侧；`/account/live-checkin-guide/script.user.js` 从 `scripts/userscripts/niu123-huya-checkin.user.js` 提供下载。
- `/api/auth/[...all]` -> 邮箱 OTP 发送、验证和登出
- `/api/account` -> 账号读取、昵称、NIU 地址、荣誉展示、居民身份、内容删除、数据合并、登出和删号
- `/api/account/avatar` and `/api/account/avatar/[version]` -> 头像上传/读取
- `/api/account/check-in` -> 打卡读取/提交
- `/api/account/check-in/live` -> Bearer Token 直播打卡；`/api/account/live-checkin-token` -> 站内联动码管理

管理员授权：`auth_users.role`（041 迁移），`lib/comment-admin.ts` 校验站内会话、当前角色、封禁和邮箱验证；`scripts/set-account-role.mjs` 指定账号授权/撤权并写审计，流程 `docs/ADMIN_ACCESS.md`。账号 API 返回当前角色供管理入口显示，所有管理 API 独立鉴权。

Primary components:

- `components/account-controls.tsx`: `AccountPanel`、登录对话框、账号侧栏、账号内容列表、资料编辑入口；`components/account-live-checkin.tsx` 管理直播联动码。
- 账号菜单“积分体系” -> `components/account-points-guide.tsx`；获取方式、去重条件与公仔商店入口，金额引用 `lib/interaction-rewards.ts` 和 `lib/companion/config.ts`。
- `components/account-passport.tsx`: 用户“社区通行证/居住许可”正反面、头像、昵称、NIU ID、地址、居民身份、荣誉、二维码、印章和 footer slogan。住址可为 `lib/account-residences.ts` 的硬编码牛棚住址，或保存时取 `locationProvince/locationCity` 的地图地址快照。
- `components/account-avatar-editor.tsx`: 头像裁剪和上传。
- `components/account-honor-art.tsx`, `components/account-honor-library-dialog.tsx`: 荣誉图标和荣誉库选择器。

Styles: `app/account.css`，尤其是 `.account-passport-*`、`.account-permit-*`、`.account-avatar-*`、`.account-honor-*`。

Server / business logic:

- `lib/auth.ts`, `lib/auth-config.ts`, `lib/auth-limits.ts`, `lib/auth-mail.ts`: better-auth、OTP、限流和邮件发送。
- `lib/account-server.ts`: session、账号资料、匿名互动合并、账号内容、登出、删号和封禁。
- `lib/account-avatar-server.ts`:头像规范化、数据库存储和版本读取。
- `lib/account-checkin-server.ts`: 每日打卡和连续/累计天数。
- `lib/account-live-checkin-token-server.ts`: 直播联动码生成、轮换、撤销及有效用户解析。
- `lib/account-honor-server.ts`, `lib/account-honors.ts`: 荣誉解锁、展示和荣誉定义。活动纪念贴纸以 `event_*` 为荣誉 ID，一一对应 `content/timeline-events.json`，素材在 `public/images/account/honors/events/<eventId>.webp`；未发放时公开显示为未解锁，展示仍受 8 个槽位限制。
- `lib/event-sticker-server.ts`: 活动贴纸资格与授予。同一 event 的登录账号评分 + 审核通过留言才算完成；评分提交、单条/批量审核和匿名合并时授予，账号接口读取两步进度；历史补发在 `scripts/sql/event-stickers/`，标准发布同步 SQL 后调用 `deploy/backfill-event-stickers.sh`，在 Web 切换前预览、验证备份并幂等补发。
- `lib/account-resident-status.ts`, `lib/account-resident-status-server.ts`, `lib/account-residences.ts`: 居民身份和牛棚住址。

Database: `deploy/postgres/011-users.sql`, `013-account-public-numbers.sql`, `020-account-avatars.sql`, `021-account-honors.sql`, `022-account-checkins.sql`, `023-account-resident-status.sql`, `024-account-niu-address.sql`, `026-account-live-checkin.sql`。

### Authenticated announcements

Purpose: 向已登录用户展示必须明确确认的全站公告，并按账号与公告版本持久记录确认状态。

Global UI: `app/layout.tsx` -> `components/announcement-prompt.tsx`。组件只请求 `/api/announcements/current`，并在 `/manage` 与 `/danmu/studio` 下停用；`lib/modal-priority.ts` 协调账号/登录流程 > 地图位置收集 > 公告，地图资料加载期间预留位置弹窗优先级。

Public API and server logic: `app/api/announcements/current/route.ts`, `app/api/announcements/[id]/acknowledge/route.ts` -> `lib/announcement-server.ts`。

Admin: `app/manage/announcements/page.tsx` -> `components/announcement-manager.tsx` -> `app/api/manage/announcements/route.ts`。Database: `deploy/postgres/029-announcements.sql`，`040-announcement-upload-images.sql` 扩展图片路径 CHECK 约束以允许上传地址；发布脚本备份后迁移并校验。

公告配图：管理台直接上传 `/api/manage/announcements/images` -> `lib/announcement-images.ts`，限管理员、同源、5MB 内的单帧 JPG/PNG/WebP，转为内容 hash 命名的 WebP；`/api/announcement-images/[file]` 只读提供图片。`ANNOUNCEMENT_IMAGE_DIR` 默认 `.local/announcement-images`，Compose 使用 `announcement-images:/app/announcement-images` 持久卷；替换/移除配图不删除历史文件。URL 白名单 `lib/announcement-image-url.ts` 和数据库 040 约束同时保留旧 `/images/announcements/` 静态图片兼容。生产代理 `deploy/nginx/announcement-image-locations.conf` 由发布脚本安装。真实上传/保存/确认及迁移幂等回归在 `tests/announcement-persistence.integration.test.ts`。

### Niuzai map and voluntary profile location

- `/map` -> `components/niuzai-map/map-experience.tsx` -> `/api/account` (当前用户资料)、`/api/v1/map/stats` (公开聚合统计)。`location-modal.tsx` 复用 `AccountDialog`、账号按钮/Select 样式，保存到 `/api/v1/profile/location`。
- `/map/[slug]` -> `province-detail.tsx` -> 同一聚合 API；`map-data.ts` 将完整省份名映射到 SVG 使用的简称。
- `data/niuzai-map/location-options.ts` 是前后端统一的省市白名单；`lib/profile-location.ts` 负责验证、动态文案和 `MIN_PUBLIC_CITY_COUNT = 3`；`lib/profile-location-server.ts` 负责当前用户读写及匿名聚合。
- 底图完整原始数据、固定版本及许可在 `data/niuzai-map/source/`；`scripts/build-niuzai-map.mjs` 生成 `china-paths.ts` 的 34 区完整几何及海上有关线段，画布包含南海诸岛；`tests/niuzai-map-geometry.test.ts` 检查区域、岛屿和画布完整性。
- `deploy/postgres/031-profile-location.sql` 在现有 `auth_users` 资料表增加 `locationProvince`、`locationCity`、`locationUpdatedAt`。位置接口仅面向当前账号，统计不返回用户信息；海外不进入中国省份统计，低于 3 人的城市只计入省份总数。
- 弹窗自动触发仅限 `/map` 的已登录且未填写账号，暂不填写按账号记录在 `sessionStorage`；手动填写/修改复用同一 Modal。`lib/modal-priority.ts` 统一协调账号、位置及公告弹窗。

### Home journey and content

Purpose: 首页时间线、首页精选视频/活动卡、访问人数、首页签到胶囊和通用导航。

Routes: `/` -> `app/page.tsx`。

Primary components: `components/moment-replay.tsx`, `timeline-time-machine.tsx`, `timeline-explorer.tsx`, `timeline-event-modal.tsx`, `timeline-journey-traveler.tsx`, `home-checkin-pill.tsx`, `visitor-banner.tsx`。

时光机：`components/timeline-time-machine.tsx` 使用 `lib/timeline-time-machine.ts` 从已解析时间轴按视频去重抽样，避免连续重复，使用 sessionStorage 记住上次视频；`components/time-machine-overlay.tsx` 管理「正面启动 → 侧面加速 → 背面穿越 → 正面抵达 → 卡片揭晓」独立全屏转场，复用同一视频的真实日期/封面/标题/链接；`lib/time-machine-flight.ts` 用 `FLIGHT_TIMING` 集中定义 0.8/1.9/4.4/5.4/6.0 秒分镜（启动/加速/隧道/抵达/揭晓），派生摄像机推进曲线与统一牛崽姿态时间线（`pilotPoseAt`，共用同一时钟）；隧道中段带一次柔和弯道，光门在 146 深度随推进逐渐接近，5.4s 卡片浮现、6.0s 才开始 3 秒倒计时；WebGL 首帧编译完成前不启动 6 秒时钟，避免首帧卡顿吞掉旅程；首页入口用 `getBoundingClientRect()` 把实际位置传给 `.tm-screen` 的 `clip-path` 起点和暖金光晕，取消按钮留在遮罩层之外保持可点。`components/time-machine-flight-scene.tsx` 在点击后动态导入 `lib/time-machine-tunnel-scene.ts`（Three.js 透视隧道：程序化内壁渐变/轻噪点/雾带、三层流动光带、真实封面与日期的回忆胶片、粒子与柔光），无 WebGL/上下文丢失时回退轻量 CSS 场景，取消/揭晓时释放 GPU、观察器和 RAF；低性能/移动端降画质。`public/images/time-machine/` 三视角 WebP（q88、透明通道无损）来自原图裁切，不重新生成，准备脚本 `scripts/prepare-time-machine-assets.mjs`。卡片完整浮现后单独计满 3 秒，后台暂停，可立即观看、取消和使用跳转备用链接；减少动态效果或素材失败时跳过飞行。V6 交互：结果阶段点击卡片以外的背景通过 `.tm-screen` 的 Pointer Events 暂停自动跳转（`data-state` 派生 traveling/revealing/countdown/paused/navigating，`pausedRef` 防止已排队的倒计时 tick 继续导航），「继续跳转」从 3 秒重新计时，「继续穿越」由 `lib/timeline-time-machine.ts` 的 `pickNextTimelineVideo` 按会话 `seen` 抽签并递增 run id 重挂载 overlay，完整重播穿越并释放旧计时器/WebGL；同一会话先遍历全部视频再进入新循环，且新循环避开刚播放的视频。样式在 `app/globals.css`，不接入精选轮播状态，浏览器检查 `npm run test:time-machine-ui`。

首页行驶小车：`timeline-journey-traveler.tsx` 复用动画帧，以 `lib/timeline-traveler-overlap.ts` 的重叠/缓冲阈值控制时光机入口渐隐及 inert，小车经过后保持隐藏、回到按钮上方时恢复；移动端和减少动态效果时保持可见。

Content and loaders: `content/home-moments.json` -> `lib/home-moments.ts`; `content/timeline-events.json` -> `lib/timeline-events.ts`; `content/videos.json` -> `lib/videos.ts`; `content/people.json` -> `lib/content.ts`; common text -> `content/site-copy.json` -> `lib/copy.ts`。

API/data flow:

- 首页精选管理：`components/home-moments-manager.tsx` -> `/api/manage/home-moments`, `/api/manage/home-video`, `/api/manage/images` -> `lib/home-moments.ts`, `lib/local-image-storage.ts` -> `content/home-moments.json` / `public/videos/home` / `public/images/home-videos`。
- 首页访客数：`components/visitor-banner.tsx` -> `lib/visitor-client.ts` -> `/api/v1/visitors` -> `lib/visitor-server.ts` -> `site_visitors` / `site_visitor_stats`。
- 首页签到：`components/home-checkin-pill.tsx` -> `/api/account/check-in` -> `lib/account-checkin-server.ts`。
- 直播伴侣进入后自动网页打卡：`companion-experience.tsx` -> `components/companion/companion-auto-checkin.tsx` -> 同一个 `/api/account/check-in`；仅真实登录账号触发，新打卡显示短 toast，开发免登录预览不触发。

### People, videos, and timeline events

Purpose: 嘉宾档案、视频关联、事件时间线、人物/事件留言和评分。

Routes: `/people`, `/people/[slug]`, `/stats`。

Primary components: `people-directory.tsx`, `person-card.tsx`, `person-modal.tsx`, `person-comments.tsx`, `person-comments-dialog.tsx`, `rating-widget.tsx`, `rating-stats.tsx`, `timeline-event-modal.tsx`。

Content: `content/people.json`, `content/videos.json`, `content/timeline-events.json`; loaders/types: `lib/content.ts`, `lib/videos.ts`, `lib/timeline-events.ts`, `lib/types.ts`, `lib/format.ts`, `lib/search.ts`。

API:

- 人物留言：`app/api/v1/people/[id]/comments/route.ts`。
- 人物评分：`app/api/v1/people/[id]/rating/route.ts`, 汇总 `app/api/v1/ratings/route.ts`。
- 事件留言：`app/api/v1/events/[id]/comments/route.ts`。
- 事件评分：`app/api/v1/events/[id]/rating/route.ts`, 汇总 `app/api/v1/event-ratings/route.ts`。
- 统一评论审核：`app/api/manage/comments/route.ts` -> `lib/comment-server.ts`, `lib/event-comment-server.ts`, `lib/moderation-server.ts`。

Database: `deploy/postgres/001-ratings.sql`, `003-comments.sql`, `007-event-comments.sql`, `008-event-ratings.sql`。评分设备和匿名身份相关代码在 `lib/rating-device.ts`, `lib/interaction-device.ts`, `lib/interaction-guard.ts`, `lib/rating-security.ts`。

### Notes / comments / moderation

Purpose: “便利贴”、人物留言、事件留言、点赞、置顶和管理员审核。

Public page: `app/say/page.tsx` -> `components/niuren-note-wall.tsx`。

Public API: `app/api/v1/notes/route.ts`, `app/api/v1/notes/[id]/like/route.ts`, `app/api/v1/comments/route.ts`, plus the person/event comment routes above。

Server logic: `lib/niuren-note-server.ts`, `lib/niuren-note-types.ts`, `lib/niuren-note-validation.ts`, `lib/niuren-note-initial.ts`, `lib/niuren-note-demo.ts`, `lib/comment-server.ts`, `lib/comment-feed.ts`, `lib/comment-types.ts`, `lib/comment-validation.ts`, `lib/event-comment-server.ts`。

Admin page/API: `app/manage/comments/page.tsx` -> `components/comment-manager.tsx` -> `app/api/manage/comments/route.ts`。管理员身份由 `lib/comment-admin.ts` 提供。

Database: `deploy/postgres/003-comments.sql`, `004-niuren-notes.sql`, `005-niuren-note-likes.sql`, `006-niuren-note-pins.sql`, `007-event-comments.sql`。

### Danmu live and hot ranking

Purpose: 实时弹幕面板、历史弹幕统计、人工精选热榜，以及点赞/收藏。

Routes: `/danmu` and `/danmu/hot`。

Primary components: `components/danmu-dashboard.tsx`, `components/danmaku-wall.tsx`, `components/danmu-hot-board.tsx`。

弹幕雷达（最近三天、按活跃时段分段的折线图）的前端日期分组、逐分钟填充、区间识别、绘图降采样与 Y 轴计算位于 `lib/danmu/radar.ts`。

External danmu client: `lib/danmu/client.ts`、`lib/danmu/route.ts`、`lib/danmu/range.ts`、`lib/danmu/schemas.ts`、`lib/danmu/types.ts`、`lib/danmu/content.ts`、`lib/danmu.ts`。

Public API: `app/api/v1/danmu/live/route.ts`, `sessions/route.ts`, `messages/route.ts`, `message-counts/route.ts`, `top-messages/route.ts`, `realtime-top-messages/route.ts`, `hot/route.ts`, `hot/[id]/reaction/route.ts`。

Server logic: `lib/danmu-hot-server.ts`, `lib/danmu-hot-content.ts`, `lib/danmu-hot-types.ts`。

Admin page/API: `app/manage/danmu-hot/page.tsx` -> `components/danmu-hot-manager.tsx` -> `app/api/manage/danmu-hot/route.ts`。运营说明另见 `docs/DANMU_CURATION.md`。

Database: `deploy/postgres/009-danmu-hot-ranking.sql`, `010-danmu-hot-session-counts.sql`, `012-danmu-hot-windows.sql`。

### Companion V1

- 使用与启动命令：`docs/COMPANION.md` 记录 Windows Chrome `--app` 独立窗口、本地/正式 URL、桌面快捷方式和本地 Web 启动方式。
- `/companion` -> `components/companion/companion-experience.tsx`，样式 `app/companion/companion.css`；独立 shell 隐藏常规导航、音乐和公告。仅登录用户挂载工作区；未登录/验证中由 `companion-login-gate.tsx` 显示入口并复用账号登录弹窗，榜单不请求，登录失效时卸载。`companion-profile.tsx` 展示登录用户身份；用 1m/5m/10m 选项卡切换 `companion-danmu-section.tsx`，各榜直接显示接口已有的最多 Top 10，容器内部滚动并复制原文。页面按窗口高度固定，底部牛崽区域始终可见。
- `components/companion/use-companion.ts` -> `lib/companion/browser-client.ts`：session creationKey、串行 seq/重试、30 秒 heartbeat（hidden 不暂停）、展示用计时；2 秒榜单 polling（hidden 暂停），错误互不影响。单元测试 `tests/companion-browser-client.test.ts`；浏览器验证 `npm run test:companion-ui`，可用 `COMPANION_UI_URL` 指定预览地址。
- 通用通知 `components/companion/companion-toast.tsx` + `companion-toast-queue.ts`：success/info/warning/error 单条队列，低优先级自动打卡提示，180ms 出现 / 2200ms 停留 / 200ms 消失；在 `companion-profile.tsx` 下方靠右定位，不占弹幕网格空间。开发 `?preview=1&checkin=1` 固定展示样式示例（含模拟 +1，不发放积分或调用 API）。
- 展示映射 `components/companion/companion-presentation.ts`：本场陪伴秒数格式化为自然语言、既有状态映射与牛崽文案。`browser-client.ts` 使用独立 `broadcast` 快照插值，不在午夜重置；未知场次显示同步中。登录态身份条保留头像/昵称、内联展示勋章、状态与本场反馈；每日统计、累计时长和积分保留在数据层。测试 `tests/companion-presentation.test.ts`。
- `/api/v1/companion/stats` 公开读取可选账号，`sessions`、`sessions/[id]/heartbeat`、`sessions/[id]/end` 为登录用户写入。
- `lib/companion/server.ts` 组合现有账号资料、头像和展示勋章；`repository.ts` 复用 pg 事务、账号生命周期共享锁，按用户 stats -> session 的顺序取得行锁。
- `live-status.ts` 为所有用户共享 5 秒缓存与 single-flight -> `lib/danmu/client.ts` 的 `getDanmuRoomLiveStatus()` -> 监听器 `/api/v1/rooms/:id/live-status`（可选 `live_session_id`，兼容旧监听器）。不使用旧 `/api/v1/danmu/live` 的 collector 状态；repository 拒绝迟到观察回退已确认场次。
- `config.ts` 集中定义 116864、30 秒心跳、75 秒最大 gap、60 秒一积分和规则版本；`accounting.ts` 复用上海日期 helper，分配每日秒数与门槛完成日的积分；`http.ts` / `rate-limits.ts` 负责 strict body、Origin 和独立进程限流。
- 数据库 `deploy/postgres/035-companion.sql`：`user_companion_stats`、`user_companion_daily`、`companion_sessions`、`companion_points_ledger`；用户级 presence cursor 防多设备重复累计，session seq 和 creation key 防重。
- `deploy/postgres/036-companion-live-sessions.sql`：`user_companion_live_sessions` 按账号/监听器直播场次持久累计秒数，stats 增加当前场次与 authority 观察时间；与原账务在同一心跳事务写入。Compose 初始化和发布脚本接入 036；`broadcast` 同时出现在 stats、create、heartbeat 响应，与数字型 `stats` 分离。
- Nginx 精确方法白名单位于 `deploy/nginx/niuren.conf.example`，个人响应全部 private/no-store；Compose 初始化与发布脚本接入 035。测试为 `tests/companion*.test.ts`；规则与部署注意见 `docs/COMPANION_BACKEND.md`。

### Streamer mobile studio

Purpose: 主播在手机、户外和移动场景下查看实时弹幕、大额礼物与当前“上头条”状态。

Route: `/danmu/studio` -> `app/danmu/studio/page.tsx` -> `components/streamer-console.tsx`。

Local demo: `/danmu/studio/demo` -> `app/danmu/studio/demo/page.tsx` -> `lib/danmu/studio-demo.ts`。仅开发环境可用，复用工作台组件，不连接实时接口。

Realtime flow: 浏览器 `EventSource` -> `/api/v1/danmu/studio/stream` -> `lib/danmu/studio-server.ts` -> 监听器 `/api/v1/rooms/:id/events`。监听器令牌只在服务端 Authorization Header 中使用；`Last-Event-ID` 由主站原样转发。初次进入及 `reset` 使用 `/api/v1/danmu/studio/bootstrap` 一次性恢复最近 chat 和房间/场次基础信息，不轮询消息。

State and types: `lib/danmu/studio-types.ts`, `lib/danmu/studio-events.ts`, `lib/danmu/studio-state.ts`。`chat` 和 `gift` 进入有上限的 feed；`paid_message_snapshot` 是独立的可替换 active state；阅读锁与暂停只缓冲展示，不关闭 SSE。

Access: `/danmu/studio/login` 将共享密码提交到 `/api/v1/danmu/studio/login`，由 `lib/danmu/studio-auth.ts` 服务端校验并签发 HttpOnly Cookie。页面、stream 和 bootstrap 独立验证该 Cookie；密码与 listener token 均不进入浏览器 URL。主播页通过 `components/site-shell.tsx` 隐藏全站 Header、Footer、音乐和背景装饰。

### Danmu audit

- `/danmu/audit` 与 `/danmu/audit/login` 由 `app/danmu/audit/` 提供。页面及样式入口在该目录，查询与双榜单位于 `components/danmu-audit/`。独立外壳由 `components/site-shell.tsx` 控制。
- `app/api/v1/danmu/audit/` 提供登录、退出、历史及高频 API。`lib/danmu/audit-auth.ts` 管理独立 HMAC Cookie，`audit-server.ts` 校验权限、分页及限流，`audit-client.ts` 访问监听器的两个固定只读接口。
- 同机网络覆盖位于 `deploy/compose.danmu-audit.yaml`。Nginx 精确路径位于 `deploy/nginx/niuren.conf.example`。接入与回滚见 [部署指南](../DEPLOYMENT.md#弹幕审计接入)。

### Shanghai Champions prediction and coins

Purpose: 2026 上海冠军赛小组/淘汰赛竞猜、赛程、结果、分数、钻石币层级和竞猜荣誉。

Public page: `app/games/shanghai-2026-group/page.tsx` -> `components/shanghai-prediction.tsx`, `components/shanghai-prediction-summary.tsx`。

Playoffs page: `app/games/shanghai-2026-playoffs/page.tsx` -> `components/shanghai-playoff-prediction.tsx`; the summary uses `components/shanghai-playoff-prediction-stats.tsx` for public prediction trends, `components/shanghai-playoff-poster.tsx` for the share poster, and `components/shanghai-playoff-team-badge.tsx` for poster team badges. Public trend data comes from `app/api/v1/tournaments/shanghai-2026/playoffs/stats/route.ts` -> `lib/shanghai-playoff-server.ts`. The Group and Playoffs pages share `components/shanghai-match-schedule.tsx` for match schedule cards, and `components/shanghai-prediction-shared.tsx` for the hero/team marks; fixed double-elimination topology is in `lib/shanghai-playoff-bracket.ts`。

Public API: `app/api/v1/tournaments/shanghai-2026/route.ts`, `predictions/route.ts`, `predictions/groups/[groupId]/route.ts`, `predictions/[stage]/route.ts`, `predictions/me/route.ts`, `score/me/route.ts`; `playoffs/route.ts` and `predictions/playoffs/route.ts` -> `lib/shanghai-playoff-server.ts`。

Server-rendered playoff share PNG: `app/api/v1/tournaments/shanghai-2026/playoffs/share-poster/route.ts` -> `lib/shanghai-playoff-server.ts` (authenticated saved picks) -> `lib/shanghai-playoff-poster-data.ts` (bracket-derived teams) -> `lib/shanghai-playoff-poster.ts`; coordinates and template version live in `lib/shanghai-playoff-poster-layout.ts`, process cache in `lib/shanghai-playoff-poster-cache.ts`, and the fixed image in `public/images/shanghai-2026/playoff-share-template-clean.png`。The route currently accepts `predictionId=me` because playoff picks have no public share ID.

Server logic/types: `lib/shanghai-prediction-server.ts`, `lib/shanghai-prediction-types.ts`, `lib/shanghai-team-profiles.ts`, `lib/prediction-scoring.ts`, `lib/shanghai-pickem-honor-server.ts`; team/roster content is `content/vct-2026-champions-rosters.json`。

Group-result email template: `docs/email-templates/shanghai-group-results.html` and `.txt`; recipient selection, production aggregate audit, and variable mapping are in `docs/SHANGHAI_GROUP_MAIL_PLAN.md`。`scripts/send-shanghai-group-mail.mjs` owns dry-run/send/status operations and the persistent campaign ledger (`deploy/postgres/032-mail-campaign-deliveries.sql`); `scripts/shanghai-group-mail-core.mjs` reuses scoring/bracket validation, fills variables, and calls Tencent SES. `scripts/build-shanghai-group-mail-runtime.mjs` prepares the stdin module for the existing production container.

小牛书上线邮件：`docs/COMMUNITY_LAUNCH_MAIL_PLAN.md`、`docs/email-templates/community-launch.{html,txt}`；`scripts/send-community-launch-mail.mjs` 提供 dry-run/send/status，`community-launch-mail-core.mjs` 管理注册用户收件范围、模板/名单摘要和试发去重，`build-community-launch-mail-runtime.mjs` 构建私有 stdin runtime；与上海活动共享 `scripts/tencent-ses.mjs` 和 `mail_campaign_deliveries` 表，活动键独立。定向测试 `tests/community-launch-mail.test.mjs`。

Admin page/API: `app/manage/shanghai-2026/page.tsx` -> `components/shanghai-prediction-manager.tsx` -> `app/api/manage/tournaments/shanghai-2026/route.ts`。

Database: `deploy/postgres/014-champions-shanghai-predictions.sql`, `015-tournament-match-undecided-times.sql`, `016-tournament-match-scores.sql`, `017-champions-prediction-scoring.sql`, `018-champions-group-standings.sql`, `019-champions-coin-thresholds.sql`, `025-champions-shanghai-schedule.sql`, `027-champions-shanghai-groups.sql`, `028-champions-shanghai-playoffs.sql`, `030-champions-shanghai-playoff-deadline.sql`。

Useful search terms: `prediction`, `group_predictions`, `knockout_predictions`, `coinTier`, `newHonors`, `上海冠军赛`。

### Ranking, games, and share posters

Purpose: 夯拉榜、盲排、淘汰赛小游戏和结果海报。

- 夯拉榜：`app/ranking/page.tsx` -> `components/ranking-board.tsx` -> `lib/ranking-items.ts` -> `content/ranking-items.json`；海报生成在 `lib/ranking-poster.ts`。
- 盲排：`app/games/blind/page.tsx` -> `components/blind-ranking-game.tsx` -> `lib/games.ts`；分享弹窗 `components/game-share-dialog.tsx`。
- 淘汰赛：`app/games/bracket/page.tsx` -> `components/bracket-game.tsx` -> `lib/games.ts`。
- 合成大牛崽：`app/games/merge-calf/page.tsx` -> `components/merge-calf/merge-calf-game.tsx` -> 浏览器按需加载 `lib/merge-calf/browser/runtime.ts` -> 独立规则核心与 Matter.js 适配层；`core/session.ts` 在每次成功合成时用真实单调时间更新 `core/combo.ts`，投放不会累计或续时，物理适配层把同一快照交给 `browser/effects.ts` 与语音；`effects.ts` 只消费 adapter 已完成的碰撞/合成事件，负责挤压、弹出、粒子、连击、浮字与瞄准线；`sprites.ts` 加载 `combo-v1` 的连击/数字/光圈/星星素材，`combo-layout.ts` 按导出图比例组合，缺图时回退文字。范围清除将下一次普通投放替换为独立炸弹，不暂停物理、不推进牛崽生成器；`session.toggleBomb/buyClear/explodeBomb` 管理装填、机会、购买及结算，`matter-adapter` 在物理更新后先引爆清除再合并剩余牛崽，`renderer` 绘制炸弹，HUD 按钮在 `merge-calf-game.tsx`；页面服务端仅在开发环境或 `MERGE_CALF_EXPERIMENTS=true` 时开放配置/seed选择，切换销毁并重建物理世界。开关或关闭特效不改变玩法。圆形头像、本地计分；登录账号的终局成绩自动提交并由服务端校验，个人最佳进入排行榜，提交回执的 `result.analytics.comboHits` 保存每局连击分布供后续平衡；互动菜单入口复用 `components/site-navigation.tsx`，游戏页仍隐藏全站 Header，暂未接钱包。规则/试玩说明 `docs/MERGE_CALF_PROTOTYPE.md`；规则测试 `tests/merge-calf*.test.ts`、浏览器回归 `scripts/check-merge-calf-ui.mjs`、反馈层检查 `scripts/check-merge-calf-fx-ui.mjs`。
- 通用海报：`lib/game-posters.ts`、`lib/ranking-poster.ts`；候选图片位于 `public/images/ranking/`。

Admin page/API: `app/manage/ranking/page.tsx` -> `components/ranking-manager.tsx` -> `app/api/manage/ranking/route.ts`, `app/api/manage/images/route.ts`。

### Music and media

Purpose: 全站背景音乐、音频上传/转码、视频资料库和 B 站导入。

- 全局播放器：`app/layout.tsx` -> `components/music-player.tsx` -> `lib/music.ts` -> `content/music.json` / `public/audio/`。
- 音乐管理：`app/manage/music/page.tsx` -> `components/music-manager.tsx` -> `/api/manage/audio`, `/api/manage/music`。
- 视频库：`app/manage/videos/page.tsx` -> `components/videos-manager.tsx`, `components/bilibili-importer.tsx` -> `/api/manage/videos`, `/api/manage/bilibili`, `/api/manage/images` -> `lib/videos.ts`, `content/videos.json`。
- 素材存储：`lib/local-image-storage.ts`；媒体路径配置：`lib/media-sources.ts`, `lib/audio-sources.ts`。
- 音视频统一维护：`docs/MEDIA_MAINTENANCE.md`；`data/media-storage.json` 共用 OSS Bucket / region、两条加速域名和首页视频压缩规格。`scripts/manage-media.mjs` -> `scripts/media/catalog.mjs`（JSON 引用、源文件检查、校验值与 manifest）、`oss.mjs`（只上传缺失对象、不覆盖删除）、`delivery.mjs`（两条线路的内容与 Range 校验）。发布脚本在 push 前调用 `npm run media:release`，凭据只在本机 `.env.media.local`；本地产物 `.local/media/`。`tests/media-maintenance.test.mjs` 覆盖清单、冲突、增量上传与加速校验。

### Local content management and operations

Purpose: 本地开发环境内容维护，以及需要管理员身份的线上运营页面。

Local content pages:

- `/manage` -> `app/manage/page.tsx` -> `components/people-manager.tsx` -> `/api/manage/people`。
- `/manage/home` -> `components/home-moments-manager.tsx` -> `/api/manage/home-moments`, `/api/manage/home-video`。
- `/manage/events` -> `components/timeline-events-manager.tsx` -> `/api/manage/timeline-events`。
- `/manage/music` -> `components/music-manager.tsx` -> `/api/manage/music`, `/api/manage/audio`。
- `/manage/videos` -> `components/videos-manager.tsx` -> `/api/manage/videos`, `/api/manage/bilibili`。
- `/manage/ranking` -> `components/ranking-manager.tsx` -> `/api/manage/ranking`。

Admin pages:

- `/manage/comments` -> `components/comment-manager.tsx` -> `/api/manage/comments`。
- `/manage/danmu-hot` -> `components/danmu-hot-manager.tsx` -> `/api/manage/danmu-hot`。
- `/manage/shanghai-2026` -> `components/shanghai-prediction-manager.tsx` -> `/api/manage/tournaments/shanghai-2026`。
- `/manage/users` -> `components/user-manager.tsx` -> `/api/manage/users`。
- `/manage/analytics` -> `components/analytics/analytics-dashboard.tsx` -> `/api/manage/analytics`；只读聚合在 `lib/analytics/queries.ts`，口径与卡片在 `lib/analytics/cards.ts`、`lib/analytics/time.ts`，样式 `app/manage/analytics/analytics.css`。

Shared management pieces: `app/manage/layout.tsx` -> `components/manage-shell.tsx`（桌面侧栏与手机抽屉）、`components/manage-nav.tsx`（完整入口、分组、开发环境门禁与 `aria-current`）、`components/manage/`（历史快照、素材信息、视频关联、焦点预览）、`lib/local-content-store.ts`（内容版本、串行写入、临时文件与有限历史）、`lib/maintenance-security.ts`（本地同源/同站读取限制）、`lib/comment-admin.ts`（站内会话 + 数据库实时管理员角色）、`app/api/manage/images/route.ts`（people/events/videos/ranking/home-promotions 图片上传）。

Journey illustration maintenance: `/manage/events` -> `components/timeline-events-manager.tsx` -> `/api/manage/timeline-events`; optional fields `journeyArtwork`, `journeyThumbnail`, `journeyFocus.{desktop,mobile,thumbnail}` are adapted by `lib/journey-artworks.ts` into the Journey V2 presentation model used by `components/journey/*`, with `timelinePhoto` as the fallback.

### Runtime, styles, and configuration

- Global layout and style: `app/layout.tsx`, `app/globals.css`, `app/account.css`。
- Site metadata/copy: `lib/site.ts`, `lib/copy.ts`, `content/site-copy.json`。
- Runtime feature flags and production validation: `lib/runtime-config.ts`。
- Database pool: `lib/database.ts`。
- Shared domain types: `lib/types.ts` and feature-specific `*-types.ts`。
- Security/rate limiting: `lib/rating-security.ts`, `lib/rating-device.ts`, `lib/interaction-device.ts`, `lib/interaction-guard.ts`, `lib/maintenance-security.ts`。
- Static metadata routes: `app/robots.ts`, `app/sitemap.ts`, `app/opengraph-image.tsx`, `app/health/route.ts`, `app/not-found.tsx`。
- Build/lint/typecheck: `package.json`, `next.config.ts`, `tsconfig.json`, `eslint.config.mjs`, `vitest.config.ts`。
- 测试入口与前置条件：`TESTING.md`；公共 Preflight 为 `scripts/testing/preflight.mjs`，回归 `tests/testing-preflight.test.mjs`，首批接入伴侣主题与社区 B 站卡片 UI 脚本；故障索引 `docs/testing/KNOWN_ISSUES.md`。
- Brand 测试计划/计时/就绪：`scripts/testing/brand-run.mjs`；原断言与矩阵：`brand-contracts.mjs`；复用 V1 `preflight.mjs`；回归 `tests/brand-test-budget.test.mjs`、`tests/testing-preflight.test.mjs`；使用与预算 `docs/testing/EFFICIENCY_V1_1.md`、`TESTING.md`。

## UI Element Map

| User-facing element | Primary source | Style / related source |
| --- | --- | --- |
| 顶部品牌、访客数、签到胶囊、导航 | `components/site-header.tsx`, `site-navigation.tsx`, `visitor-banner.tsx`, `home-checkin-pill.tsx` | `app/globals.css`, `lib/visitor-client.ts`, `/api/v1/visitors`, `/api/account/check-in` |
| 首页 Hero / 首页精选轮播 | `app/page.tsx`, `components/moment-replay.tsx` | `app/globals.css`, `lib/home-moments.ts`, `content/home-moments.json` |
| 时间线节点、事件卡、事件弹窗 | `components/timeline-explorer.tsx`, `timeline-event-modal.tsx` | `app/globals.css`（基础布局与响应式）、`app/home-brand.css`（首页 Brand V1 时间轴材质，`[data-niu-home]` 作用域）、`app/brand-v1.css`（事件弹窗纸面材质；portal 根节点补 `[data-niu-brand]`）、`lib/timeline-events.ts`；验收 `scripts/check-home-timeline-ui.mjs` / `docs/BRAND_V1_HOME_TIMELINE_V1.md` / `docs/BRAND_V1_EVENT_MODAL_V1.md` |
| 账号侧栏、用户信息和账号内容列表 | `components/account-controls.tsx` | `app/account.css`, `app/brand-v1.css`（Brand V1 账号控件）, `/api/account` |
| 通行证/居住许可封面 | `components/account-passport.tsx` | `app/account.css` 中 `.account-passport-*`；`public/images/account/passport-cover*.png` |
| 通行证头像 | `components/account-passport.tsx`, `components/account-avatar-editor.tsx` | `.account-passport-*`, `.account-avatar-*`; `/api/account/avatar` |
| 通行证二维码 | `components/account-passport.tsx` | `.account-passport-qr*`; `public/images/account/qrcode-web-v1.webp` |
| 通行证印章和 footer slogan | `components/account-passport.tsx` | `.account-passport-seal`, `.account-passport-footer*`; `public/images/account/stamp-web-v1.webp` |
| 居民身份、牛棚住址 | `components/account-controls.tsx`, `account-passport.tsx` | `.account-permit-*`; `lib/account-resident-status*.ts`, `lib/account-residences.ts` |
| 荣誉栏 / 荣誉徽章 / 荣誉库 | `components/account-passport.tsx`, `account-honor-art.tsx`, `account-honor-library-dialog.tsx` | `.account-passport-honor-*`, `.account-honor-*`; `public/images/account/honors/` |
| 登录/邮箱 OTP | `components/account-controls.tsx` | `app/account.css`; `/api/auth/[...all]`, `lib/auth*.ts` |
| 嘉宾搜索、人物卡片、人物详情 | `components/people-directory.tsx`, `person-card.tsx`, `app/people/[slug]/page.tsx` | `app/globals.css`; `lib/search.ts`, `lib/content.ts` |
| 人物/事件留言和评分 | `components/person-comments.tsx`, `rating-widget.tsx`, `timeline-event-modal.tsx` | `app/globals.css`; `/api/v1/people/*`, `/api/v1/events/*` |
| 想对牛人说便利贴墙 | `components/niuren-note-wall.tsx` | `app/globals.css`; `/api/v1/notes*`, `lib/niuren-note-server.ts` |
| 弹幕墙 / 实时弹幕面板 | `components/danmaku-wall.tsx`, `danmu-dashboard.tsx` | `app/globals.css`; `app/api/v1/danmu/*` |
| 弹幕热榜、点赞/收藏 | `components/danmu-hot-board.tsx` | `app/globals.css`; `/api/v1/danmu/hot*`, `lib/danmu-hot-server.ts` |
| PUBG 地图侧栏、艾伦格、泰戈与米拉玛密室点位 | `components/pubg-tool.tsx` | `data/pubg/*-secret-rooms.ts`; `app/globals.css`; `public/images/pubg/erangel-map.webp`、`taego-map.png`、`miramar-map.webp` |
| 夯拉榜和候选图片 | `components/ranking-board.tsx` | `app/globals.css`; `lib/ranking-items.ts`, `content/ranking-items.json`, `public/images/ranking/` |
| 上海竞猜分组、分数、钻石币 | `components/shanghai-prediction.tsx`, `shanghai-prediction-summary.tsx` | `app/globals.css`; `lib/shanghai-prediction-server.ts`, `lib/prediction-scoring.ts` |
| 盲排/淘汰赛按钮和结果海报 | `components/blind-ranking-game.tsx`, `bracket-game.tsx`, `game-share-dialog.tsx` | `app/globals.css`; `lib/games.ts`, `lib/game-posters.ts` |
| 全局音乐播放器 | `components/music-player.tsx` | `app/globals.css`, `lib/music.ts`, `public/audio/` |
| 管理台导航、内容表单、审核列表 | `app/manage/layout.tsx`, `components/manage-shell.tsx`, `components/manage-nav.tsx` 及各 `*-manager.tsx` | `app/manage/manage.css`; `app/globals.css`; 对应 `/api/manage/*` |

## API Map

### Account/auth

- `/api/auth/[...all]`: `app/api/auth/[...all]/route.ts` -> `lib/auth.ts`, `lib/auth-limits.ts`, `lib/database.ts`。
- `/api/account`: `app/api/account/route.ts` -> `lib/account-server.ts`, `lib/account-honor-server.ts`, `lib/account-checkin-server.ts`, `lib/account-resident-status*.ts`。
- `/api/account/avatar*`: `app/api/account/avatar/route.ts`, `[version]/route.ts` -> `lib/account-avatar-server.ts`。
- `/api/account/check-in`: `app/api/account/check-in/route.ts` -> `lib/account-checkin-server.ts`。
- `/api/account/check-in/live`: `app/api/account/check-in/live/route.ts` -> `lib/account-live-checkin-token-server.ts` -> `lib/account-checkin-server.ts`。
- `/api/account/live-checkin-token`: `app/api/account/live-checkin-token/route.ts` -> `lib/account-live-checkin-token-server.ts`。

### Public interaction/data

- `/api/v1/visitors`: `lib/visitor-server.ts`。
- `/api/v1/people/[id]/comments`, `/api/v1/events/[id]/comments`, `/api/v1/comments`: `lib/comment-server.ts`, `lib/event-comment-server.ts`。
- `/api/v1/people/[id]/rating`, `/api/v1/ratings`: `lib/rating-server.ts`。
- `/api/v1/events/[id]/rating`, `/api/v1/event-ratings`: `lib/event-rating-server.ts`。
- `/api/v1/notes`, `/api/v1/notes/[id]/like`: `lib/niuren-note-server.ts`。
- `/api/v1/tournaments/shanghai-2026/*`: `lib/shanghai-prediction-server.ts`。
- `/api/v1/danmu/*`: upstream access in `lib/danmu/client.ts`; hot ranking persistence in `lib/danmu-hot-server.ts`。
- `/api/v1/merge-calf/leaderboard` (GET) and `/api/v1/merge-calf/scores` (POST): `lib/merge-calf/score-server.ts`, validation in `lib/merge-calf/core/score.ts`, table `merge_calf_scores`。

### Management

- Content JSON writes: `/api/manage/people` -> `lib/content.ts`; `/api/manage/videos` and `/api/manage/bilibili` -> `lib/videos.ts`; `/api/manage/timeline-events` -> `lib/timeline-events.ts`; `/api/manage/home-moments` -> `lib/home-moments.ts`; `/api/manage/music` -> `lib/music.ts`; `/api/manage/ranking` -> `lib/ranking-items.ts`。
- Local save safety: JSON routes require `If-Match` content versions and write through `saveLocalContent()`; snapshots live under ignored `.local/content-history/<content-name>/` and are listed/restored through `/api/manage/content-history`。
- Local media read helpers: `/api/manage/media-info` returns image dimensions/format/size for editor previews; `/api/manage/timeline-events/impact` checks event comments, ratings and unlocked honors before deletion。
- Media uploads/transcoding: `/api/manage/images` -> `lib/local-image-storage.ts`; `/api/manage/audio` and `/api/manage/home-video` use `ffmpeg-static` and write under `public/`。
- Moderation: `/api/manage/comments` -> comment/note moderation libs; `/api/manage/danmu-hot` -> `lib/danmu-hot-server.ts`; `/api/manage/tournaments/shanghai-2026` -> `lib/shanghai-prediction-server.ts`; `/api/manage/users` -> `lib/account-server.ts`。
- Operations analytics: `/api/manage/analytics` -> `lib/analytics/queries.ts` (read-only aggregate snapshot), `lib/analytics/cards.ts`, with `scope=live` for the 30-second companion block。
- Cinema submissions: `POST /api/v1/cinema/submissions` -> `resolveCinemaVideoInput()` -> `createCinemaSubmission()`；管理员 `GET /api/manage/cinema/submissions`、`PATCH /api/manage/cinema/submissions/[id]` 审核待处理投稿；后台“带入录入”复用现有切片解析和草稿/发布流程。

## Data Flow Shortcuts

- 账号：`AccountPanel` -> `/api/account` -> `account-server` / account feature servers -> `auth_users` and account-related tables。
- 邮箱登录：`AccountLoginDialog` in `account-controls` -> `/api/auth/[...all]` -> better-auth + Tencent SES -> auth tables/session。
- 通行证二维码/头像：`AccountPassport` -> static `public/images/account/qrcode-web-v1.webp` or `/api/account/avatar/[version]`; editor writes through `/api/account/avatar` -> `auth_user_avatars`。
- 签到：`HomeCheckinPill` or account panel -> `/api/account/check-in` -> `account-checkin-server` -> `user_checkins` -> honor evaluation。
- 便利贴：`NiurenNoteWall` -> `/api/v1/notes` -> `niuren-note-server` -> `niuren_notes`; likes use `/api/v1/notes/[id]/like` -> `niuren_note_likes`。
- 人物留言/评分：UI modal/widget -> person API route -> `comment-server` / `rating-server` -> PostgreSQL aggregate tables。
- 事件留言/评分：`TimelineEventModal` -> event API route -> event server -> PostgreSQL event tables。
- 上海竞猜：`ShanghaiPrediction` -> tournament/prediction/score APIs -> `shanghai-prediction-server` -> prediction tables -> `prediction-scoring` / pick'em honor server。
- 弹幕热榜：`DanmuHotBoard` -> public hot API -> `danmu-hot-server`; 管理员导入/审核 -> manage API -> daily/window/session count tables and published items。
- 内容维护：manager component -> local `/api/manage/*` route -> schema parser -> matching `content/*.json` and `public/` asset directory。

## User Language -> First Files

| User wording | Start here |
| --- | --- |
| “通行证”“居住许可”“居民身份” | `components/account-passport.tsx`, `components/account-controls.tsx`, `app/account.css` |
| “二维码” | `components/account-passport.tsx`, `app/account.css` `.account-passport-qr*`, `public/images/account/qrcode-web-v1.webp` |
| “头像” | `components/account-passport.tsx`, `components/account-avatar-editor.tsx`, `app/account.css`, `app/api/account/avatar/route.ts` |
| “荣誉栏”“勋章” | `components/account-passport.tsx`, `components/account-honor-art.tsx`, `components/account-honor-library-dialog.tsx`, `lib/account-honor-server.ts` |
| “签到”“成长体系”“累计天数” | `components/home-checkin-pill.tsx`, `components/account-controls.tsx`, `lib/account-checkin-server.ts` |
| “昵称”“NIU ID”“牛棚住址” | `components/account-controls.tsx`, `components/account-passport.tsx`, `/api/account`, `lib/account-server.ts` |
| “便利贴”“想对牛人说” | `app/say/page.tsx`, `components/niuren-note-wall.tsx`, `lib/niuren-note-server.ts` |
| “人物留言”“事件留言” | `components/person-comments.tsx`, `components/timeline-event-modal.tsx`, `lib/comment-server.ts`, `lib/event-comment-server.ts` |
| “评分”“评分统计” | `components/rating-widget.tsx`, `components/rating-stats.tsx`, `lib/rating-server.ts`, `lib/event-rating-server.ts` |
| “竞猜”“Pick'em”“钻石币”“上海冠军赛” | `components/shanghai-prediction.tsx`, `lib/shanghai-prediction-server.ts`, `lib/prediction-scoring.ts` |
| “弹幕”“弹幕热榜” | `components/danmu-dashboard.tsx`, `components/danmu-hot-board.tsx`, `lib/danmu/*`, `lib/danmu-hot-server.ts` |
| “时间线”“行程节点” | `components/timeline-explorer.tsx`, `components/timeline-event-modal.tsx`, `lib/timeline-events.ts` |
| “夯拉榜”“排行榜” | `components/ranking-board.tsx`, `lib/ranking-items.ts`, `content/ranking-items.json` |
| “首页轮播”“精选视频” | `components/moment-replay.tsx`, `lib/home-moments.ts`, `content/home-moments.json` |
| “音乐播放器”“背景音乐” | `components/music-player.tsx`, `lib/music.ts`, `content/music.json` |
| “管理台”“内容维护” | `app/manage/*/page.tsx`, 对应 `components/*-manager.tsx`, `app/api/manage/*` |

## Verification Notes

- 本地图覆盖稳定的页面、组件、API、业务逻辑、数据库迁移和主要 UI 元素；不试图列出每个文件或每个 CSS selector。
- 路径均按当前仓库结构核对；内容文件与静态素材的存在性由 `scripts/verify-content.mjs` 及各 `lib` loader 在运行时/构建时校验。
- 未记录未确认的 middleware、独立 hooks 目录或独立 utilities 目录：当前仓库没有这些目录/入口，通用 helper 分布在 `lib/` 和组件内部。
