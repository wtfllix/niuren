# 牛棚语音 V1 本轮交付

2026-10-09：网站入口、号码与 session 服务、生命周期 Worker、管理员后台和自动测试已实现；生产构建通过。用户暂时没有两个普通 KOOK 账号或移动端，因此强制客户端验收未完成，不能认定可以发布。生产启用与验收开关默认均为 false，没有生产部署、生产迁移、生产 KOOK 修改或 git commit。

地址调整：采用 `niu123.net/kook` 主站路径，新增 `app/kook/*` 为产品入口及加入接口，旧 `/voice` 页面跳转、新旧 join 共用校验；导航与登录返回同步。60项牛棚回归、Typecheck、Worker编译、Lint通过；本机新页面200、旧入口及号码链接308到对应新地址。仍未部署到公网。

## 1. 项目审计结果

已在开发前执行并记录 `git status --short`、`git diff --stat`；原始结果及架构结论见 [AUDIT.md](AUDIT.md)。开始时已有 11 个 tracked 文件变更、1607 行增加/74 行删除，以及网站、邮箱和上一轮 KOOK 的未提交文件，均保留。复用 Next.js16/Node>=22/TS5.9、PostgreSQL17+pg 原生 SQL、Better-auth 邮箱 OTP、Cloudflare Access 管理后台、既有签名匿名 Cookie、Nginx/Docker Compose 和 KOOK HTTP/WebSocket。未引入另一 ORM、SQLite、Redis 或 Webhook。

## 2. 修改文件

新增主体：

- 页面与样式：`app/kook/page.tsx`、`app/kook/[code]/page.tsx`、`app/kook/join/[code]/route.ts`、`app/voice/voice.css`；`components/voice-room.tsx`。
- 后台：`app/manage/voice/page.tsx`、`voice-manager.css`、`components/voice-manager.tsx`、`app/api/manage/voice/route.ts`。
- 网站 API：`app/api/voice/route.ts`、`query/route.ts`、`fixed/route.ts`、`[code]/route.ts`。
- 业务：`lib/voice/config.ts`、`types.ts`、`secrets.ts`、`permissions.ts`、`web.ts`、`service.ts`、`repository.ts`、`rate-limits.ts`、`events.ts`、`worker.ts`、`health.ts`；共享 `lib/database-locks.ts`。
- 迁移与验证：`deploy/postgres/034-voice-codes-and-sessions.sql`；`tests/voice/service.test.ts`、`routes.test.ts`、`cookies.test.ts`；`scripts/check-voice-ui.mjs`、`start-voice-preview.mjs`、`start-voice-test-db.mjs`；`tsconfig.voice.json`。
- 文档：本目录 AUDIT/V1/SMOKE_TEST/DELIVERY。

更新：`lib/kook/client.ts` 的 Invite API、`permissions.ts` 的被动连接/讲话常量、`websocket.ts` 健康状态；旧 repository 复用共享锁；`components/site-navigation.tsx`、`manage-nav.tsx`；`.env.example`、`.dockerignore`、Dockerfile、compose.yaml、package.json、tsconfig.json、tsconfig.kook.json、systemd 示例、README 与 docs/code-map.md。共享 KOOK/Voice 相对导入改为 `.ts`，独立编译使用 TS rewriteRelativeImportExtensions 输出 `.js`，同时兼容 Next Turbopack。Next 自动生成 next-env.d.ts 随构建更新。工作区其余既有变更不属于本轮网站语音实现。

## 3. 数据库 migration

034 新增六表：`voice_codes`、`voice_sessions`、`voice_worker_sessions`、`voice_worker_events`、`voice_request_limits`、`voice_admin_audit`。字符串号码与运行资源分开，初始 900 个号码。新增唯一/部分唯一索引防号码冲突、一个用户多个固定号、一个浏览器多个临时号、一个号码多个 live session。只在本机现有隔离集群应用站点迁移；生产未执行。Worker 不迁移数据库；已有生产库需手动审批应用 034。旧033及旧房间记录未覆盖。

## 4. 新增环境变量

`KOOK_VOICE_CATEGORY_ID`、`KOOK_VOICE_MAX_ACTIVE_SESSIONS=30`、`VOICE_UNUSED_TTL_MINUTES=15`、`VOICE_EMPTY_TTL_MINUTES=10`、`VOICE_ENABLED=false`、`VOICE_INVITE_SMOKE_VERIFIED=false`。复用已有 `KOOK_BOT_TOKEN`、`KOOK_GUILD_ID`、`KOOK_VOICE_DEFAULT_LIMIT=8`、数据库、匿名 Cookie 密钥、网站认证和管理员配置。详情见 [V1.md](V1.md)。测试 Token 不进入源码、浏览器、日志或文档。

## 5. 新增 API

`GET/POST /api/voice`、`POST /api/voice/query`、`POST /api/voice/fixed`、`POST /api/voice/{code}`、`GET /kook/join/{code}`、`GET/POST /api/manage/voice`。校验 JSON/Origin/体积与身份，私人响应不缓存。公开 JSON 不含 Channel/Invite 内部字段或管理凭证；join 验证后 303 跳转 KOOK，失败回网站统一提示。无需登录查询/加入/创建临时号；固定领取才要求网站登录。

## 6. WebSocket Worker 运行方式

`npm run voice:worker:build` 编译，`.env.voice.local` 后 `npm run voice:worker:start`。本机站点 `npm run voice:dev:test`（4185），数据库 `voice:db:test` 限制本机55433既有测试集群。Docker 同镜像独立服务 `voice-worker` 通过 Compose `voice` profile 显式选择，也提供 systemd 示例；不能同时使用两种运行载体。单 Gateway PostgreSQL 所有权锁排斥旧 Card Worker。只启用 WebSocket，心跳/sn/resume/有界重连，处理 joined/exited/deleted；无 Webhook、@创建或 Card 创建入口。

## 7. KOOK Bot 所需权限

开发者后台配置 Bot 与 WebSocket，将 Bot 加入目标服务器，创建专用隐藏分类。Bot 需要查看、语音连接、创建 Invite、管理频道、管理频道权限覆写、管理 Invite，以及被动连接/自由麦/讲话；不必授予服务器管理员，也不再需要 Card 消息/置顶权限。分类全体成员先拒绝 VIEW/主动 CONNECT，Bot 显式允许；角色/分类 API 403 必须修复后继续。启动获取自身 ID，不手填 Bot ID。

## 8. 临时号码分配机制

无需登录；随机选择 AVAILABLE TEMPORARY，排除 FIXED、RESERVED、已占用号和所有未关闭 session。短事务、全局分配 advisory lock、条件 UPDATE、唯一索引保证最终唯一，最多12次冲突重试。池满或全局 session 达上限返回明确503。关闭释放，可复用；未知创建结果隔离时暂不释放。

## 9. 固定号码唯一性机制

账号直接领取，无审批或理由；事务验证账号/号型/状态，条件 UPDATE 与唯一索引保护并发，一个账号一个 FIXED/已分配 RESERVED。每号码 live-session 部分唯一索引加跨进程 code 锁，十个进入请求共用一次启动，固定号跨多次 session 保留。管理员替换有显式复选授权、owner锁、目标预验证及事务审计。

## 10. 匿名 manage token 安全方案

32字节安全随机值，不能从号码推导。HttpOnly/Lax Cookie，生产 Secure；数据库只存用途隔离 SHA256哈希，常量时间核验。另用既有签名 Cookie 做浏览器防刷身份。无凭证/错误凭证/号码本身均不可管理。失败的并发请求不写新管理 Cookie，避免覆盖成功请求；仅已持久化该确切哈希的不确定创建可保留凭证。清 Cookie 不提供身份找回，TTL与管理员可以回收。

## 11. KOOK Channel 权限实现

2026-10-09 用户明确接受「房间可见，但普通成员只能邀请进入」。分类继续保护半配置频道；完成配置的 DB 语音 Channel 默认角色 allow `VIEW_CHANNEL | VOICE_PASSIVE_CONNECT | VOICE_FREE_MIC | VOICE_SPEAK`，deny `VOICE_CONNECT | CREATE_INVITE`；Bot 显式允许查看、主动/被动连接、自由麦、讲话、生成邀请。普通成员不从频道列表主动进入，也不能自行生成邀请；网站生成的链接可分享。管理员/服务器所有者仍能绕过限制。已有 DB ACTIVE 房间只在精确符合旧策略时原地转换，保留 Channel/Invite；任意未知覆写不自动放开。无新 migration。普通账号、PC/移动端真实进入和拒绝主动连接待新策略验收。

## 12. Invite 生命周期

创建具体 Channel 的 Invite，保存 HTTPS 白名单域名 URL/code；前端分享网站号码话术。Invite 随 session 关闭撤销，列举并删除对应 Channel 全部 Invite，再删 Channel；失败仍尝试删除 Channel，状态 CLOSING 继续补偿。Join 对超过60秒未验证的资源重新核对，缺失 Invite 更新；reconcile 也校验。普通用户实际旧 Invite 失效与跨客户端直达尚待验收。

## 13. 自动回收机制

每60秒扫描：从未加入15分钟，或加入过后连续空房10分钟。加入清空 empty_since、首次加入记录 first_joined_at；exit及轮询调用真实 user-list，删除前再查。临时号释放，固定/已分配预留号保留。网络失败不据此误删、空房计时重置。在测试服恢复运行时，已超时未使用 session 已被实际自动关闭；有人进出与10分钟连续空房仍待普通客户端实测。

## 14. Reconcile 机制

启动以及每五轮维护校验 CREATING/ACTIVE/CLOSING：存在性、邀请进入权限、Invite、人数。ACTIVE缺Channel关闭；CLOSING重试；已知CREATING补偿；重启重新核对并清空无法证明连续空闲的时间。仅处理DB记录的资源，不删除未知分类频道。网站账号删除后先清理其session，再释放普通固定号/保留特殊号。分配后尚未写入session就崩溃的临时号码，在未使用TTL到期、持code锁再次确认无session后释放；新近准备中的号码保留。无channel_id的未知创建结果占位告警，人工核对恢复。

## 15. Rate limit

PostgreSQL持久计数、HMAC IP/browser；join IP60/分钟、浏览器20/分钟、全局1000/分钟；create IP40/10分钟、浏览器2/分钟且最多一个临时号、全局100/分钟和30个live session；管理/领取 IP120/分钟、浏览器20/分钟。15分钟内错误浏览器6次/IP100次触发冷却，429及Retry-After。共享IP保留其他浏览器正常使用空间；不默认验证码，无公开枚举列表。

## 16. 管理后台

`/manage/voice`：当前语音（号码/类型/状态/人数/创建/空闲时间、强制关闭）、固定号码（网站归属/领取/最后使用）、特殊号码（添加预留/取消/分配/归属）。复用 Cloudflare Access 身份校验，操作日志记录管理员、号码、目标账号及前后状态；强制关闭先写请求日志，远程失败可追踪。普通 RESERVED 提示「该号码暂不可领取」，不引导联系管理员。

## 17. 自动测试结果

全项目 Vitest **66文件通过，622项通过、1项既有跳过**。牛棚语音新增60项，涵盖真实隔离PostgreSQL的分配/领取/启动并发、哈希权限、正常与异常生命周期、权限/Invite补偿、去重/reconcile与崩溃占位恢复、后台替换、持久限流，以及API/Cookie契约。共享 Gateway 的5项协议测试覆盖心跳/resume/reconnect/sn/处理失败。

Playwright **13项检查通过**：手机宽度无横向溢出、匿名无登录墙、HttpOnly凭证、分享话术、房主设置、关闭、并发首次创建凭证保护、网站OTP登录领取、后台明确替换防护、预留号分配、归属展示、十个并发固定号进入共用一个Invite、关闭fixed session保留号码。真实KOOK测试服创建/修改/删除API参与这些检查，但未让普通KOOK账号实际进入语音。截图在 `artifacts/voice/`；本机缺中文系统字体，QA临时注入官方Noto字体，产品CSS未改变。

## 18. Typecheck / lint / 构建

`npm run typecheck`（Next typegen + tsc）、`npm run voice:worker:build`、正式HTTPS配置的 `npm run build` 均通过。`npm run lint` 无错误；既有生成文件 `artifacts/shanghai-group-mail/bulk-runtime.mjs` 有一条未使用readFile警告，本轮未修改。`git diff --check`通过。构建仅在本机，没有发布镜像或部署。

## 19. 尚未进行的实机测试

用户确认暂时缺少两个普通账号/移动端，因此未完成：未入服/已入服普通账号的Invite加入和直达正确语音、讲话、其他动态频道隐藏和禁止主动连接、PC与移动端全链路、真实joined/exited人数与最后退出计时、真实客户端旧Invite失效、有人使用期间Worker重启恢复。逐项步骤及状态在 [SMOKE_TEST.md](SMOKE_TEST.md)。网站窄屏测试与API读回不能替代这些验收。

## 20. 已知风险

隐私和普通客户端直达语音尚未证实，生产保持关闭。KOOK缺少已验证创建幂等键，响应丢失需隔离人工核对；删除持续失败不能保证立即清理。最后空房查询与删除之间仍有竞争窗口，停机恢复宁可延后回收。三位号码不是强秘密，限流不能消除所有猜测；Invite可以被持有者转发至session关闭。匿名管理Cookie丢失不可找回，管理员会绕过KOOK频道权限。旧Card消息/旧私人频道未自动迁移或批量删除，新Worker忽略它们；启用新V1前按已确认范围处理遗留入口。默认开关关闭不会自动撤销既有Invite，需Worker完成资源关闭。

生产迁移、配置、Token隔离与发布仍需另行明确指令，本轮未自动执行。

受限线上测试发布准备（本次新增授权）：仅提交本功能及必需共享组件，排除邮箱/打卡指南/虎牙测试页/旧Card业务。用户允许034备份校验后迁移。服务器端测试口令门禁已验证，正式隐私验收标记仍false。干净发布副本586项测试通过、1项既有跳过，Lint无警告/错误，Typecheck与Worker编译通过；已完成口令页面、未认证API拒绝、签名HttpOnly会话和授权查询浏览器验证。按DEPLOYMENT第0节提交后由发布脚本执行最终检查、CI镜像与精确SHA部署。本条是准备记录，实际部署结果以本轮最终回复为准。
