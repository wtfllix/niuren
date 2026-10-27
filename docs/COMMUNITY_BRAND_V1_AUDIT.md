# 小牛书 V1 品牌审计与替换清单

审计基线：97dfde3，当前为 detached HEAD；存在首次资料设置相关未提交改动，已逐文件留存 SHA-256 和本地备份 `.local/community/brand-audit/`，本轮不覆盖。生成源码在 `.local/community/source/{vue3-project,express-project}`；可维护适配入口为 `scripts/prepare-community.mjs` 和 `deploy/community/`，不得只改生成目录。

## 实施边界

保留已经存在的主站 SSO 映射、账号 ID、独立 MySQL 与本地媒体适配；不新增 SSO、不共享主站密码或表。本轮不执行生产 SQL、不提交、不部署。主站入口保持隐藏。

## 替换计划

| 范围 | 处理 |
| --- | --- |
| index / manifest / package / env 示例 | 小牛书标题、三千牛棚社区 PWA、原作者 author 保留，新增二开说明；不改依赖与构建命令 |
| Logo / 图标 | 复用主站 site-brand.png 和 app/icon.png，补齐 ico / iOS / Android |
| 默认头像 | 使用现有 say-note-cow.png，24 个兼容头像统一官方中性牛崽，不用勋章 |
| 占位图 | 代码绘制奶油白、浅绿通用图片占位符，无新角色 |
| 用户可见文案 | 按下表 A 类指定文件逐条改名；user_id 与 SQL 数据库名保持 |
| 关于页 | 保留作者头像、署名、项目地址、版权和 AGPL，说明真实 SSO、本地存储和日志处理 |
| 表情 | 禁用两个旧品牌专属组，保留 Emoji 与历史内容渲染；新组牛崽心情/牛棚日常等待合法雪碧图 |
| 邮件 | 改发件人默认、主题和绿色模板；不动验证码或 SMTP 算法、生产配置 |
| 服务 | local 默认；IP 查询默认关闭且不发请求；敏感词治理保留并默认开启 |
| 文档/下载 | 保留路由布局；仅中文有效文档，旧多语言 URL 回中文；源码指向当前修改版 source.tar.gz，取消虚假版本/安装包 |

## 功能、配置和验证基线

- Vue：Vite / Vue3 / Pinia；Express：Node + MySQL。前端 `npm ci && npm run build`，后端 `npm ci && node --check app.js`（无独立编译脚本）。
- 登录注册：现有 auth-store 通过主站登录，独立注册接口保持禁用；管理员独立登录。
- 发布、评论、点赞、收藏、关注、搜索、通知：仍用原版 API；public 发帖强制待审；首版视频由现有 COMMUNITY_VIDEO_ENABLED=false 控制。
- 图像：前端 upload.js -> /api/upload/single -> 现有 niuren-media.cjs，本地图片持久卷，无需第三方图床。
- 配置：checked-in production compose 为 local、EMAIL_ENABLED=false（身份由现有主站提供）、视频关闭；不会读取或输出生产密钥。本轮调整未来构建默认与配置示例，不改线上实例。
- 关于页现有“从不收集 IP”“不会上传第三方”等承诺不符合实际 SSO、访问日志与可选 OSS，应修正。
- 文档路由当前 /doc 与镜像 COPY /doc 的解析候选不一致，需要补 /doc；中文索引与正文同步。
- 既有测试：community bridge / SSO / media / backup，首次资料浏览器验收；新增品牌静态资源、配置、邮件、Emoji、文档索引与页面浏览器回归。

## 全部已定位品牌引用

A 用户可见旧品牌：替换；B 原作者/版权/来源：保留；C 历史兼容标识/注释：保留或说明；D 废弃外部资源：禁用默认并清理展示，不触及真实用户内容。

| 分类 | 位置 | 当前内容 |
| --- | --- | --- |
| A | `vue3-project/index.html:6` | <title>小石榴 - 你的校园图文部落</title> |
| B | `vue3-project/index.html:30` | <a href="/source.tar.gz" style="position:fixed;bottom:4px;right:8px;z-index:9999;font-size:11px;color:#777">社区源码 · XiaoShiLiu / ZTMYO · AGPL-3.0</a> |
| C | `express-project/utils/email.js:2` | * 小石榴校园图文社区 - 邮件发送工具 |
| B | `express-project/utils/email.js:5` | * @author ZTMYO |
| B | `express-project/utils/email.js:6` | * @github https://github.com/ZTMYO |
| A | `express-project/utils/email.js:54` | subject: '【小石榴校园图文社区】邮箱验证', |
| A | `express-project/utils/email.js:57` | <h1 style="color: #333; text-align: center;">小石榴校园图文社区</h1> |
| C | `express-project/config/config.js:2` | * 小石榴校园图文社区 - 应用配置文件 |
| B | `express-project/config/config.js:5` | * @author ZTMYO |
| B | `express-project/config/config.js:6` | * @github https://github.com/ZTMYO |
| C | `express-project/config/config.js:88` | database: process.env.DB_NAME ／／ 'xiaoshiliu', |
| A | `express-project/config/config.js:201` | name: process.env.EMAIL_FROM_NAME ／／ '小石榴校园图文社区' |
| D | `express-project/config/config.js:207` | api: process.env.IP_LOCATION_API ／／ 'https://opendata.baidu.com/api.php', |
| C | `vue3-project/src/main-upstream.js:2` | * 小石榴校园图文社区 |
| B | `vue3-project/src/main-upstream.js:4` | * @author ZTMYO |
| B | `vue3-project/src/main-upstream.js:5` | * @github https://github.com/ZTMYO/XiaoShiLiu |
| A | `vue3-project/src/components/UserInfoCard.vue:130` | const currentUserId = userStore.userInfo.user_id // 当前用户的小石榴号 |
| A | `vue3-project/src/components/UserInfoCard.vue:131` | const userId = props.userInfo.id // 传入的用户ID（小石榴号） |
| C | `vue3-project/src/components/UserInfoCard.vue:225` | // 确保使用正确的用户ID（小石榴号） |
| C | `vue3-project/src/utils/imageUtils.js:194` | * @param {string／number} userKey - 用户唯一标识（小石榴号等） |
| C | `vue3-project/src/utils/mentionParser.js:70` | // 生成用户主页链接，使用小石榴号作为路由参数 |
| C | `vue3-project/src/stores/about.js:6` | * 集中管理关于小石榴模态框的显示状态 |
| A | `vue3-project/src/stores/comment.js:60` | user_id: comment.user_display_id ／／ comment.user_id, // 小石榴号（用于导航） |
| A | `vue3-project/src/stores/comment.js:107` | user_id: reply.user_display_id ／／ reply.user_id, // 小石榴号（用于导航） |
| A | `vue3-project/src/views/layout/components/LayoutHeader.vue:15` | const logoUrl = new URL('@/assets/imgs/小石榴.png', import.meta.url).href |
| A | `vue3-project/src/views/layout/components/LayoutHeader.vue:197` | <img :src="logoUrl" alt="小石榴" /> |
| A | `vue3-project/src/views/layout/components/LayoutHeader.vue:202` | <input v-model="searchText" type="text" placeholder="搜索小石榴" @keydown="handleKeyDown" |
| A | `vue3-project/src/views/layout/components/LayoutHeader.vue:237` | <img :src="logoUrl" alt="小石榴" /> |
| A | `vue3-project/src/components/mention/MentionModal.vue:230` | currentUserId.value = userResponse.data.user_id // 使用小石榴号而不是数字ID |
| A | `vue3-project/src/views/notification/index.vue:224` | id: item.from_user_id, // 使用from_user_id字段（小石榴号）用于导航 |
| A | `vue3-project/src/views/notification/index.vue:340` | id: item.from_user_id, // 使用from_user_id字段（小石榴号）用于导航 |
| A | `vue3-project/src/views/notification/index.vue:410` | id: item.from_user_id, // 使用from_user_id字段（小石榴号）用于导航 |
| C | `vue3-project/src/views/notification/index.vue:751` | // 获取最新的关注状态 - 使用小石榴号来获取关注状态 |
| A | `vue3-project/src/views/admin/CommentAudit.vue:89` | { key: 'user_display_id', label: '小石榴号', type: 'user-link', sortable: false }, |
| A | `vue3-project/src/views/admin/CommentAudit.vue:110` | { key: 'user_display_id', label: '小石榴号', placeholder: '搜索用户小石榴号' }, |
| B | `vue3-project/src/views/download/index.vue:8` | const GITHUB_URL = 'https://github.com/ZTMYO/XiaoShiLiu' |
| A | `vue3-project/src/views/download/index.vue:26` | <h1 class="download-title">小石榴图文社区</h1> |
| C | `vue3-project/src/components/DetailCard.vue:879` | // 使用小石榴号进行用户跳转 |
| A | `vue3-project/src/components/DetailCard.vue:1603` | const shareUrl = `【${props.item.title}-${props.item.author}／ 小石榴 - 你的校园图文部落】${window.location.origin}/post?id=${props.item.id}` |
| A | `vue3-project/src/views/admin/CollectionManagement.vue:12` | { key: 'user_display_id', label: '用户小石榴号', type: 'user-link', sortable: false }, |
| A | `vue3-project/src/views/admin/CollectionManagement.vue:24` | { key: 'user_display_id', label: '小石榴号', placeholder: '搜索用户小石榴号' }, |
| A | `vue3-project/src/components/menu/CommonMenu.vue:57` | 关于小石榴 |
| A | `vue3-project/src/views/admin/AdminLayout.vue:11` | <h2 class="logo-text">小石榴管理后台</h2> |
| A | `vue3-project/src/views/admin/AdminLayout.vue:152` | const logoUrl = new URL('@/assets/imgs/小石榴.png', import.meta.url).href |
| A | `vue3-project/src/views/admin/CommentManagement.vue:13` | { key: 'user_display_id', label: '评论者小石榴号', type: 'user-link', sortable: false }, |
| A | `vue3-project/src/views/admin/CommentManagement.vue:28` | { key: 'user_display_id', label: '小石榴号', placeholder: '搜索用户小石榴号' }, |
| A | `vue3-project/src/components/modals/SiteSearchModal.vue:40` | <span>搜索「小石榴」文档中的标题与内容，如：部署、接口、数据库</span> |
| A | `vue3-project/src/views/user/index.vue:324` | <div class="user-id text-ellipsis">小石榴号：{{ userStore.userInfo?.user_id ／／ '' }}</div> |
| A | `vue3-project/src/views/user/UserProfile.vue:268` | <div class="user-id text-ellipsis">小石榴号：{{ userInfo?.user_id ／／ '' }}</div> |
| B | `vue3-project/src/views/doc/index.vue:21` | const GITHUB_URL = 'https://github.com/ZTMYO/XiaoShiLiu' |
| A | `vue3-project/src/views/doc/index.vue:483` | <p class="doc-side-head-title">小石榴图文社区</p> |
| B | `vue3-project/src/views/doc/index.vue:640` | <p class="doc-footer-copy">Copyright © 2026 ZTMYO. Released under AGPL-3.0 License.</p> |
| C | `vue3-project/src/components/WaterfallFlow.vue:840` | // 使用小石榴号作为用户页面路径参数 |
| A | `vue3-project/src/views/admin/LikeManagement.vue:18` | { key: 'user_display_id', label: '用户小石榴号', type: 'user-link', sortable: false }, |
| A | `vue3-project/src/views/admin/LikeManagement.vue:40` | { key: 'user_display_id', label: '小石榴号', placeholder: '搜索用户小石榴号' }, |
| A | `vue3-project/src/views/admin/AuditManagement.vue:85` | { key: 'user_display_id', label: '用户小石榴号', type: 'user-link', sortable: false }, |
| A | `vue3-project/src/views/admin/AuditManagement.vue:191` | { key: 'user_display_id', label: '用户小石榴号', placeholder: '搜索用户小石榴号' }, |
| A | `vue3-project/src/views/admin/FollowManagement.vue:12` | { key: 'follower_display_id', label: '关注者小石榴号', type: 'user-link', sortable: false }, |
| A | `vue3-project/src/views/admin/FollowManagement.vue:15` | { key: 'following_display_id', label: '被关注者小石榴号', type: 'user-link', sortable: false }, |
| A | `vue3-project/src/views/admin/FollowManagement.vue:26` | { key: 'follower_display_id', label: '关注者小石榴号', placeholder: '搜索关注者小石榴号' }, |
| A | `vue3-project/src/views/admin/FollowManagement.vue:27` | { key: 'following_display_id', label: '被关注者小石榴号', placeholder: '搜索被关注者小石榴号' } |
| A | `vue3-project/src/components/modals/AboutModal.vue:8` | <div class="about-logo"><img :src="logoUrl" alt="小石榴" /></div> |
| A | `vue3-project/src/components/modals/AboutModal.vue:10` | <h2 class="about-title">关于小石榴</h2> |
| A | `vue3-project/src/components/modals/AboutModal.vue:24` | 小石榴校园图文社区是一个面向开发者与学习者的开源示例项目，旨在提供从前端到后端的完整实践范本，帮助大家学习现代 Web 应用的架构设计、工程化与业务实现。 |
| B | `vue3-project/src/components/modals/AboutModal.vue:29` | <a href="https://github.com/ZTMYO" target="_blank" class="author-link"> |
| B | `vue3-project/src/components/modals/AboutModal.vue:31` | <img class="author-avatar" :src="ztmyoUrl" alt="ZTMYO"> |
| B | `vue3-project/src/components/modals/AboutModal.vue:33` | <p class="author-name">@ZTMYO</p> |
| D | `vue3-project/src/components/modals/AboutModal.vue:57` | <strong>图片存储：</strong>灌装的示例图片来自 <a href="https://t.alcy.cc/" target="_blank" class="api-link"><img |
| D | `vue3-project/src/components/modals/AboutModal.vue:61` | <strong>图片上传：</strong>用户上传图片使用了 <a href="https://api.aa1.cn/doc/360tc.html" target="_blank" |
| A | `vue3-project/src/components/modals/AboutModal.vue:65` | <strong>属地查询：</strong>IP属地查询服务使用 <a href="https://www.baidu.com/" target="_blank" |
| D | `vue3-project/src/components/modals/AboutModal.vue:66` | class="api-link"><img :src="baiduUrl" alt="百度" class="api-icon">百度opendata</a>，实现精准的IP属地定位功能。 |
| B | `vue3-project/src/components/modals/AboutModal.vue:107` | <p>&copy; 2026 小石榴校园图文社区. Made with ❤️ by @ZTMYO</p> |
| A | `vue3-project/src/components/modals/AboutModal.vue:125` | const logoUrl = new URL('@/assets/imgs/小石榴.png', import.meta.url).href |
| A | `vue3-project/src/components/modals/AboutModal.vue:126` | const ztmyoUrl = new URL('@/assets/imgs/ztmyo.png', import.meta.url).href |
| A | `vue3-project/src/components/modals/AboutModal.vue:129` | const baiduUrl = new URL('@/assets/imgs/百度.ico', import.meta.url).href |
| A | `vue3-project/src/components/modals/AuthModal.vue:11` | <h2 class="auth-title">{{ isLoginMode ? '登录小石榴' : '注册小石榴' }}</h2> |
| A | `vue3-project/src/components/modals/AuthModal.vue:17` | <label for="user_id" class="form-label">小石榴号</label> |
| A | `vue3-project/src/components/modals/AuthModal.vue:20` | :placeholder="isLoginMode ? '请输入小石榴号' : '请输入小石榴号（3-15位字母数字下划线）'" maxlength="15" |
| A | `vue3-project/src/components/modals/AuthModal.vue:198` | errors.user_id = '请输入小石榴号' |
| A | `vue3-project/src/components/modals/AuthModal.vue:203` | errors.user_id = '小石榴号长度必须在3-15位之间' |
| A | `vue3-project/src/components/modals/AuthModal.vue:208` | errors.user_id = '小石榴号只能包含字母、数字和下划线' |
| A | `vue3-project/src/components/modals/AuthModal.vue:220` | errors.user_id = '小石榴号已存在' |
| A | `vue3-project/src/components/modals/AuthModal.vue:434` | unifiedMessage.value = '请输入小石榴号' |
| A | `vue3-project/src/views/admin/PostAudit.vue:114` | { key: 'user_display_id', label: '小石榴号', type: 'user-link', sortable: false }, |
| A | `vue3-project/src/views/admin/PostAudit.vue:158` | { key: 'user_display_id', label: '用户小石榴号', placeholder: '搜索用户小石榴号' } |
| A | `vue3-project/src/views/admin/NotificationManagement.vue:36` | { key: 'user_id', label: '接收者小石榴号', type: 'number', required: true, placeholder: '请输入接收者小石榴号' }, |
| A | `vue3-project/src/views/admin/NotificationManagement.vue:61` | { key: 'user_display_id', label: '接收者小石榴号', placeholder: '搜索接收者小石榴号' }, |
| A | `vue3-project/src/components/site/SiteHeader.vue:30` | const logoUrl = new URL('@/assets/imgs/小石榴.png', import.meta.url).href |
| A | `vue3-project/src/components/site/SiteHeader.vue:68` | <img :src="logoUrl" alt="小石榴" /> |
| A | `vue3-project/src/views/admin/PostManagement.vue:32` | { key: 'user_display_id', label: '小石榴号', type: 'user-link', sortable: false }, |
| A | `vue3-project/src/views/admin/PostManagement.vue:142` | { key: 'user_display_id', label: '作者小石榴号', placeholder: '搜索作者小石榴号' } |
| A | `vue3-project/src/views/admin/UserManagement.vue:60` | { key: 'user_id', label: '小石榴号', type: 'user-link', sortable: false, maxLength: 15 }, |
| A | `vue3-project/src/views/admin/UserManagement.vue:116` | { key: 'user_id', label: '小石榴号', type: 'text', required: true, placeholder: '请输入小石榴号', maxlength: 15 }, |
| A | `vue3-project/src/views/admin/UserManagement.vue:362` | { key: 'user_id', label: '小石榴号', placeholder: '搜索小石榴号' }, |
| A | `vue3-project/src/views/admin/AdminLogin.vue:16` | <img :src="logoUrl" alt="小石榴" /> |
| A | `vue3-project/src/views/admin/AdminLogin.vue:19` | <h1 class="brand-title">小石榴 · 后台管理系统</h1> |
| A | `vue3-project/src/views/admin/AdminLogin.vue:87` | <h1 class="ml-title">小石榴</h1> |
| A | `vue3-project/src/views/admin/AdminLogin.vue:138` | const logoUrl = new URL('@/assets/imgs/小石榴.png', import.meta.url).href |
| A | `vue3-project/src/views/admin/ReportAudit.vue:83` | { key: 'reporter_display_id', label: '举报人小石榴号', type: 'user-link', sortable: false }, |
| A | `vue3-project/src/views/admin/SessionManagement.vue:12` | { key: 'user_display_id', label: '用户小石榴号', type: 'user-link', sortable: false }, |
| A | `vue3-project/src/views/admin/SessionManagement.vue:26` | { key: 'user_display_id', label: '小石榴号', placeholder: '搜索用户小石榴号' }, |
| A | `vue3-project/src/views/search/components/UserCard.vue:14` | <div class="user-id">小石榴号：{{ user.userId }}</div> |
| A | `vue3-project/src/views/search/components/UserCard.vue:91` | const currentUserId = userStore.userInfo.user_id // 当前用户的小石榴号 |
| A | `vue3-project/src/views/search/components/UserCard.vue:92` | const userId = props.user.user_id ／／ props.user.userId // 用户的小石榴号 |
| A | `vue3-project/src/views/search/components/UserCard.vue:229` | handleFollow(userId) // 使用小石榴号进行关注操作 |
| A | `vue3-project/src/views/search/components/UserCard.vue:233` | handleUnfollow(userId) // 使用小石榴号进行取消关注操作 |
| C | `vue3-project/src/views/admin/components/CrudTable.vue:1116` | // 根据点击的字段获取对应的小石榴号 |
| A | `vue3-project/src/views/admin/components/CrudTable.vue:1134` | console.error('无法获取用户的小石榴号，字段:', fieldKey, '数据:', item) |
