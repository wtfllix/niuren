# 三千牛棚 · KOOK 私人牛棚 V1

此实现只提供 KOOK 内部交互，不连接网站账号。开发前工作区与技术审计见 [IMPLEMENTATION_AUDIT.md](IMPLEMENTATION_AUDIT.md)。

## 实现与运行方式

- 独立 Node WebSocket worker，入口 `lib/kook/worker.ts`。网站进程不加载机器人，不注册 webhook，不需要开放 HTTP 入站端口。
- 复用项目 PostgreSQL/pg 连接设置、zod、原生 fetch、TypeScript 和 Vitest。没有新增 ORM、SQLite、Redis 或运行依赖。
- 用 `pg_advisory_lock` 限制同一 guild 一个 worker；业务用每个 owner 的锁序列化修改/关闭/扫描，创建预留用 guild 事务锁限制全局数量。数据库部分唯一索引防止同 owner 的多个未删除房间。
- WebSocket 请求不压缩的 gateway；6 秒 HELLO/PONG 超时；25–35 秒心跳；按 sn 缓冲、顺序处理、跳过重复；处理成功后持久化 sn，再用于心跳/resume。信令 5 清空旧会话并重新获取 gateway。重连退避上限 30 秒，单条异常不退出进程，队列最大 1000 条。
- API timeout 10 秒，最多三次安全读取/明确 429 重试，Retry-After 超过 30 秒直接失败。POST 网络超时/5xx 不盲目重放。

官方依据：[WebSocket](https://developer.kookapp.cn/doc/websocket)、[Gateway/resume](https://developer.kookapp.cn/doc/http/gateway)、[频道与权限 API](https://developer.kookapp.cn/doc/http/channel)、[Card](https://developer.kookapp.cn/doc/cardmessage)、[Button 事件](https://developer.kookapp.cn/doc/event/user)。

## 准备测试服务器

1. 在 KOOK 客户端新建独立测试服务器。测试账号必须是普通成员，不授予管理员；服务器管理员会绕过频道限制。
2. 在 [KOOK 开发者平台](https://developer.kookapp.cn/) 创建应用/机器人，复制 Bot Token，将机器人加入测试服务器。消息接收方式选择 WebSocket，关闭 Webhook；允许机器人接收频道消息、系统 Button 点击和语音进出事件。后台选项名称以当前控制台为准。
3. 建一个文字频道，例如「🤖｜牛棚服务」，并建一个专用分类「私人牛棚」。
4. 客户端设置打开开发者模式，右键复制服务器 ID、文字频道 ID、分类 ID、管理员用户 ID。
5. 专用分类的全体成员覆写拒绝「查看频道」「连接语音」；其他普通角色/普通用户不能有显式允许查看/连接的覆写。分类只给机器人显式允许。否则 worker 启动和创建会拒绝配置。新频道在逐条设置权限前继承此私密分类。
6. 机器人角色至少需要频道管理、管理角色权限、查看频道、发送消息、管理消息/置顶、连接语音、语音管理（踢出语音）。授权范围需覆盖服务频道与私密分类；角色层级需足够修改对应权限。无需给房主服务器管理权限。能否执行覆写与踢人必须在测试服验证，建议先按最小权限配置；不要为用户授予管理员。

## 环境文件

在项目根目录新建 `.env.kook.local`（已被 git 忽略），不要将 Token 贴入聊天、提交到源码或使用 NEXT_PUBLIC_ 前缀：

```dotenv
# 已有 PostgreSQL；测试时填写独立测试库，绝不能误填生产库。
DATABASE_URL=postgresql://postgres:YOUR_TEST_PASSWORD@127.0.0.1:55432/kook_test
DATABASE_SSL=false
KOOK_BOT_TOKEN=
KOOK_GUILD_ID=
KOOK_SERVICE_CHANNEL_ID=
KOOK_PRIVATE_CATEGORY_ID=
KOOK_ADMIN_USER_IDS=
KOOK_VOICE_DEFAULT_LIMIT=8
KOOK_VOICE_MAX_LIMIT=12
KOOK_VOICE_EMPTY_TTL_MINUTES=10
KOOK_VOICE_CREATE_COOLDOWN_SECONDS=60
KOOK_VOICE_MAX_ACTIVE_ROOMS=30
KOOK_CARD_DELIVERY=direct
```

管理员 ID 用逗号分隔。人数上限限制 2–99，default 不能超过 max；其他数字严格校验。机器人 User ID 在启动时从 `/user/me` 获取。

## 数据库与启动

迁移文件：`deploy/postgres/033-kook-private-voice-rooms.sql`，含六张表：

| 表 | 用途 |
| --- | --- |
| kook_voice_rooms | 房间状态、远程 ID、空房计时、创建不确定标志 |
| kook_voice_room_members | OWNER / INVITED 与唯一 room/user |
| kook_bot_pending_actions | 持久化两分钟输入流程 |
| kook_bot_cards | 消息来源、操作者、房间、允许动作、有效期 |
| kook_bot_entries | 固定入口 msg_id 与置顶是否成功 |
| kook_bot_sessions | session_id 与最后成功处理 sn |

迁移以事务执行且表/索引创建幂等。worker 不自动建表或执行迁移；已有生产数据库必须人工审阅并按项目发布流程安排迁移。

可用 `npm run kook:db:test` 创建专用本机测试集群（127.0.0.1:55433/postgres），自动将该测试库地址补充到 `.env.kook.local` 并仅对测试集群执行 033；此脚本拒绝其他数据库目标。若使用自备测试库，确认目标后手动执行迁移。

接着运行：

```sh
npm run kook:build
npm run kook:preflight
npm run kook:start
```

`kook:start` 读取 `.env.kook.local`；其他环境文件可使用：

```sh
node --env-file=/absolute/path/to/test.env .local/kook-bot/kook/worker.js
```

worker 应由进程管理器监管并启用异常重启；`deploy/kook/niuren-kook.service.example` 提供独立 systemd 样例。启用前修改目录、Node 路径和运行用户，先构建 worker。此样例不会自动安装或启动，也未改动现有网站发布流程。

## Card 与用户流程

- 服务频道普通消息/KMarkdown 的 `extra.mention` 含机器人 ID 时打开菜单；过滤机器人自身与其他 bot 的消息。
- 管理员发送 `@机器人 初始化牛棚菜单`：创建并置顶固定 Card，数据库记录 ID，重启不重复发送。置顶失败后再次初始化重试。旧消息删除/入口换频道后，发送 `@机器人 重建牛棚菜单`。
- 固定创建按钮的 value 是 `voice_room:create`，click 是 `return-val`；固定 Card 对所有服务频道用户开放，每位点击用户只管理自己的房间。
- 所有管理 Card 记录 msg_id、实际收件人、room_id、允许的 action、TTL。每次点击重新校验 `body.user_id`、当前 DB owner/status 与消息上下文。旧房间 Card 不能作用于新房间，其他人转发/伪造/点击不会得到管理权。
- 普通私聊/临时菜单有效十分钟；普通频道 fallback 菜单有效一分钟，过期后扫描删除。每个 action-group 最多四个按钮。
- 邀请、移除、改名均要求同一房主、指定服务文字频道、两分钟内的下一条符合条件输入；私聊 Card 的提示也明确要求回服务频道发送后续输入。重新 @机器人会取消旧输入流程。
- 移除成员删除 user 覆写，并踢出在线语音成员。失败立即尝试修复；无法撤销时尝试关闭房间，保留 DELETING 状态重试。
- 修改名称统一清洗 Unicode 控制/格式字符、换行，最多 40 个 Unicode 字符，保留 🐮 前缀。频道名以纯文本展示，避免 KMarkdown 注入。
- 动态 capacity 严格解析整数并检查 2 <= n <= configured max，同时校验确为该 Card 提供的按钮。
- 关闭先显示确认 Card，确认前再次验证 owner。关闭状态持久化后删除远程频道，成功清理 members/pending。重复 close 不再次调用删除。
- 不生成未经验证的语音频道跳转链接。

## 临时 Card 的真实点击验证

默认 `KOOK_CARD_DELIVERY=direct`，这是临时点击实机测试尚未通过时的私聊 fallback。

分类配置尚未就绪时，也可先用只处理帮助点击的 smoke 模式：

```sh
npm run kook:build
npm run kook:smoke:cards
```

它会给配置的管理员各发一张临时 Card 和私聊 Card，使用同一个 worker 单实例锁/会话保存，但不创建、修改、清理任何房间。结束后停止此模式，再运行完整 worker。

完整 worker 模式下，管理员在服务频道发送：

```text
@机器人 测试临时按钮
```

机器人会尝试发 `temp_target_id=管理员 ID` 的临时 Card。管理员点击后应收到帮助 Card，日志必须出现同一 msg_id 的：

```json
{"event":"kook_card_button_verified","delivery":"temporary","action":"voice_room:help"}
```

同时让另一测试账号确认临时 Card 不可见。至少重复十次点击/重新发送，并测试桌面与移动客户端。若临时发送 API 被拒绝，自动 fallback 私聊；若发送成功却没有点击事件，不能由 HTTP 返回推断可用，保持 direct。两项均通过才将配置改为 `temporary` 并重启。

私聊受限时可选择 `KOOK_CARD_DELIVERY=channel`，操作者鉴权不变，过期 Card 在每分钟维护时尝试删除；API 删除失败会持续重试，服务器端仍拒绝过期点击。

## 私密权限与失败处理

```ts
VIEW_CHANNEL   = 2048
VOICE_CONNECT  = 32768
VOICE_FREE_MIC = 4194304
default deny   = VIEW_CHANNEL | VOICE_CONNECT
member allow   = VIEW_CHANNEL | VOICE_CONNECT | VOICE_FREE_MIC
```

默认角色使用 `type=role_id,value="0"`；房主/邀请成员/机器人使用 `type=user_id,value=user ID`。先 create 覆写，后 update allow/deny，读取最终权限验证。机器人保持管理访问，不实际占用语音。

创建流程：DB CREATING → 标记远程创建不确定 → 创建 type=2、voice_quality=2、指定分类的频道 → 保存 channel_id → default deny → owner/bot allow → 验证权限 → ACTIVE。

创建后任一权限/持久化步骤失败，立即尝试删除已知 channel_id；失败保留 DELETING 供重试。不存在对应频道时将 DB 标记 DELETED，网络/权限错误需成功列出 guild 频道后才能判定不存在。

启动 reconcile 校验 CREATING/ACTIVE/DELETING；已知 CREATING 回滚，DELETING 重试删除，ACTIVE 修复成员权限与多余覆写。之后每五次维护扫描重复 reconcile，只处理 DB 明确记录的频道，不遍历删除分类下的未知频道。

## 连续空房回收

每轮维护后等待 60 秒，读取 ACTIVE 的语音在线成员列表：

- 有成员：empty_since 清空。
- 无成员且无 empty_since：从本次确认空房开始计时。
- 无成员且达到默认十分钟：删除前再次读取成员，再按 DELETING → DELETED 关闭。
- 语音加入/退出事件也会清空旧计时，下一次扫描重新确认，防止两次扫描之间短暂使用后仍沿用旧计时。
- 请求失败不计为空房，同时清空不可靠计时。启动恢复也清空旧计时，避免把停机期间未知占用算作连续空闲。

实际删除时间可能比 TTL 晚一轮扫描或 API 重试时间。只删除数据库中的机器人房间，不删除管理员手建频道。

## 自动检查

```sh
npm run typecheck
npm run lint
npm run kook:build
npm run test:kook
npm test
```

KOOK 集成测试会自行创建 /tmp 下的全新 PostgreSQL 集群，随机 localhost 端口，仅应用 033 到测试库；不会读取 DATABASE_URL 或访问真实 KOOK。受限沙箱需要允许本机端口和子进程。测试覆盖创建/并发/全局限制/冷却/DB 唯一索引、权限、回滚、pending 邀请/移除/名称/人数、owner/stale/伪造按钮、固定入口、空房/中途有人/API 失败、恢复、HTTP 重试与 WebSocket 协议。

## 实机发布验收记录

当前代码与模拟 API 测试不替代真实 KOOK 客户端验收。逐项记录日期、worker SHA、客户端版本、账号类型、成功/失败与截图或日志位置；禁止记录 Token。

| 验收 | 步骤 | 当前记录 |
| --- | --- | --- |
| @菜单 | 房主在指定频道 @机器人用户；其他频道应无响应 | 已确认最近用户消息提及的是角色而非 Bot 用户，等待真实用户 mention |
| 临时仅本人可见 | 管理员发测试指令，两账号对照 | 用户已确认小号不可见（2026-10-08/09） |
| 临时 Button | 至少十次 return-val，日志确认 temporary 点击 | 已发送/用户已点击，但未收到 temporary 点击日志；不标记通过，使用 direct fallback |
| 私聊 Button | 点击私聊 Card，日志确认 direct 点击 | 已确认真实 message_btn_click、身份校验与帮助 Card 回复 |
| 固定入口 | 管理员初始化、发送、置顶、记录 msg_id | 测试服已通过真实发送和置顶 |
| 语音类型 | 固定按钮创建，核对 API type=2 与客户端语音图标 | 已通过真实固定按钮创建与 API type=2 核对 |
| **未邀请成员不可见（强制）** | 已入服普通小号刷新频道列表，不应看到新牛棚 | 用户反馈小号不可见，需确认小号已入服后再标记最终通过 |
| **房主可见并能进入（强制）** | 房主看到频道、加入、自由麦正常讲话 | 用户已确认可见并能进入；API owner allow 已读回核对 |
| **邀请后立即可见（强制）** | 房主邀请小号，小号刷新并加入/讲话 | 待实机 |
| 移除立即不可见 | 移除在线小号，应被踢出且频道消失 | 待实机 |
| 非房主无管理权限 | fallback 公开 Card 用小号点击，或日志测试转发旧 Card | 待实机 |
| 设置与关闭 | 改名、人数、取消关闭、确认关闭、重复点击 | 待实机 |
| 空房回收 | 默认十分钟连续空房；中途加入必须重置 | 待实机 |
| 重启恢复 | 已有房间重启 worker，再 @继续邀请/修改/关闭 | 待实机 |

5/6/7 对应三项强制隐私验收未通过时，不上线。

## 已知边界与运维

- KOOK 没有频道创建事务/已验证的创建幂等键。远程创建成功后响应丢失，或进程在保存 channel_id 前崩溃，会留下 creation_uncertain=true 且 channel_id 为空的 CREATING。保持锁定并计入全局上限；只允许管理员核对后修复，不按名称猜测删除未知频道。专用分类必须事先拒绝普通成员查看/连接，因此此窗口也不会默认公开。核对后人工填入已确认 channel_id 让 reconcile 回滚，或确认没有频道后标记 DELETED；不要自动删除未知分类频道。
- 删除 API 持续不可用时无法保证立即远程删除；保留 DELETING、日志告警，每五轮扫描重试。需要运维监控 room_rollback_pending / room_reconcile_failed / room_create_uncertain。
- Bot 停机/失联期间无法即时观测成员，恢复后重新计空闲，宁可延后删除。用户可在最后成员查询和删除之间加入，这是 KOOK 缺少原子“仅当为空删除”API 的竞争窗口。
- 服务器管理员会绕过频道权限；这符合 KOOK 行为。管理员手动改变分类或成员角色权限可能影响私密性，须限制服务器权限管理者并监控覆写。
- 普通邀请失败会保留 durable intent、报告未完成，并由 reconcile 修复；不会把失败项报成已成功邀请。
- 凭证只在 server-side 环境文件，日志只输出固定字段；不打印原始 API message/headers、gateway URL、用户输入或异常对象。
- 不自动提交、不执行生产迁移、不启动生产 worker、不修改生产 KOOK。

## 本轮自动验证记录

- `npm run test:kook`：52 项通过（含临时 PostgreSQL 实际连接完全关闭后再停止集群的 teardown 检查）。
- `npm run typecheck`、`npm run kook:build` 已通过。
- 最终全项目 Vitest：63 个文件通过，562 项通过，1 项既有跳过。
- `npm run lint` 无错误；既有 `artifacts/shanghai-group-mail/bulk-runtime.mjs` 有一条 readFile 未使用警告，本轮未修改该生成文件。
- 实机已验证 Bot 身份、服务文字频道、分类类型，修正了配置的服务器短号与 API guild_id 差异。初期 403 由未分配管理权限导致；随后管理权限已修复。分类全体成员 VIEW/CONNECT deny 与 Bot 显式 allow 已在用户指定的测试服务器补齐并读回验证；保留其他权限，完整 worker 已成功 WebSocket resume。
- 本轮只在本机专用测试集群应用 033，未触碰生产数据库。
