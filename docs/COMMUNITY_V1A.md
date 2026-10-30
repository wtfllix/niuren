# 小牛书机器人系统 V1-A：安全基础与统一发布服务

基线 `6799e46b9c7bf2b6a2937c475aec8edee34154a6`。本轮只实现基础服务；未开发机器人管理页、生成、采集、调度或机器人业务表。工作开始时 Git 工作区干净；未连接生产数据库、未 commit、未部署。

## 1. 修改文件

| 文件 | 用途 |
| --- | --- |
| `deploy/community/publication.cjs` | 共用发布、编辑、送审、拒绝、删除、权限、校验、版本、幂等与事务 |
| `deploy/community/publication-runtime.cjs` | 现有 Express API 适配、身份提取、请求/响应兼容 |
| `deploy/community/comment-review.cjs` | 评论批准/拒绝锁、计数和审计事务 |
| `deploy/community/apply-publication.mjs` | 在固定上游源码上迁移路由、移除旧帖子写入 hooks、修复公开字段、注入上传归属 |
| `deploy/community/migrate.cjs` | 版本/校验和/锁/失败保护迁移执行器 |
| `deploy/community/migrations/001-publication.sql` | 内容版本、事件、幂等请求、媒体归属四张基础表 |
| `deploy/community/migrations/002-post-status.sql` | 增量补全 `posts.status=3` 注释 |
| `deploy/community/publication-start.cjs` | 迁移成功后才加载 app、开放 HTTP 和启动既有巡检/机审 |
| `deploy/community/backend.Dockerfile` | 使用上述启动入口 |
| `deploy/community/media.cjs` | 新上传文件与认证身份的归属登记，同事务提交 |
| `deploy/community/moderation.cjs` | 抽出事务内批准/取消接口，人工与机审共用发布事件、维护 @ 通知 |
| `deploy/community/moderation-runtime.cjs` | 注入共用事件记录 |
| `scripts/prepare-community.mjs` | 接入适配，打包全部基础服务、迁移与源码授权交付文件 |
| `scripts/check-community-publication.mjs` | 真实临时 MySQL 8 + 生成后 Express 路由集成验证 |
| `tests/community-publication.test.mjs` | 服务身份、内容/媒体校验、版本、幂等、回滚测试 |
| `tests/community-comment-review.test.mjs` | 评论并发模型与失败回滚测试 |
| `tests/community-migrations.test.mjs` | 校验和、重复执行、dirty、版本乱序、迁移互斥测试 |
| `package.json` | 社区定向回归与 MySQL 集成测试命令 |
| `docs/code-map.md` | 记录新的稳定服务与迁移归属 |
| `docs/COMMUNITY_V1A.md` | 本交付说明 |
| `docs/COMMUNITY_ADMIN_HARDENING_PLAN.md` | 独立密码/令牌加固与兼容迁移设计 |

`.local/community/source/` 为重新生成的本地验证产物，不作为手工维护源；其中上游仍固定为 `2a499ffe55ffa5a40bb102c14681fa96199300df`，归档校验和不变。

## 2. 安全修复

- 公开 `GET /api/users/:id` SQL 投影移除 `u.email`。检查用户列表、用户搜索、综合搜索、帖子列表/详情、用户帖子/收藏/点赞列表、评论、通知和统计的用户投影，未发现其他同类公开邮箱投影。本人认证接口及管理员受保护接口保留所需私有字段；没有全局删除 email。
- 视频编辑改由共享服务解析 `video.url/coverUrl` 和分离的 `video_url/cover_url`，消除未定义变量，支持仅修改文字时保留视频/封面。
- 评论审核使用独占连接与 `FOR UPDATE`。状态、计数增减、audit 同事务；重复批准/拒绝不重复计数；拒绝后再批准返回 409，避免重新公开已替换为“违规评论”的文本。
- 管理员帖子 CRUD 全部迁移，移除旧 autocommit 写入 hooks。管理员显式 `status=0` 变为同事务“写入待审版本 → 人工批准”；编辑不再直接改状态绕过审计。批量删除同事务、固定 ID 顺序，并维护标签计数与相关数据。
- `0=已发布、1=草稿、2=待审、3=审核拒绝`；新版本不继承旧批准，非公开状态继续只对作者可见。
- 普通帖子入口拒绝管理员 JWT。HTTP 请求无法创建 `bot_service` 身份，正文中附带 actor/type 等声明不会赋予机器人权限。核心服务也拒绝未实现的机器人身份。
- 新关联媒体必须属于执行身份并存在有效登记；URL 必须来自社区或配置的固定媒体 origin，无 query/hash、凭据或路径穿越。正文 inline 图片也校验。新上传记录使用已通过认证中间件的身份，不能由请求正文指定。

管理密码 SHA2、localStorage 管理令牌本轮没有修改，独立方案见相邻文档。主站 SSO、管理主站白名单绑定、上传存储位置、OSS 协议、分类、点赞/收藏和机审供应商配置保持原有实现。

## 3. 共享服务接口

`createPublication({ pool, moderation, sanitizeContent, env })` 为依赖注入的业务入口。`pool` 是 MySQL 连接池，`sanitizeContent` 复用现有内容过滤器，`moderation` 复用既有图文机审实现。

| 接口 | 语义 |
| --- | --- |
| `create(actor, body, key?)` | 校验并创建帖子、媒体/标签关联、不可变内容快照；草稿或送审 |
| `update(actor, id, body, key?)` | 锁定帖子、校验作者/管理员，更新并创建新版本；重新审核 |
| `submit(actor, id, body, key?)` | 明确将新版本送审，写入 audit 并在启用时机审入队 |
| `approve(actor, id)` | 仅管理员；锁定待审帖子，经既有共用发布函数批准、审计、通知 |
| `reject(actor, id)` | 仅管理员；关闭机审租约并标记 3，记录拒绝 |
| `remove(actor, ids)` | 作者或管理员；同事务删除帖子、关联数据，保留版本/事件供追溯 |

`actor={kind:'user'|'admin', id:string}` 来自通过原认证的请求；业务层再次查验账号是否存在/活跃。`bot_service` 已在版本/事件身份枚举预留，但核心服务明确拒绝，尚无服务凭据或 HTTP 通路；禁止拿 user/admin JWT 模拟机器人。

每次内容写入生成 UUID revision 与完整快照 SHA-256，保存标题、过滤后正文、作者、分类、类型、图片描述、视频/封面和标签；事件记录 create/edit/submit/publish/reject/delete 及执行身份。机审依旧校验内容 hash、策略 hash、租约和状态，批准时在同一事务记录 publish 事件。历史版本及事件不随帖子删除级联丢失，也不从公开帖子 API 返回。

标题最大 200 字符，正文 UTF-8 原文最大 60000 字节；存在的分类才可关联，继续允许空分类。标签最多 20 个、单个最多 50 字符，去重并校验；最多 20 张图片，描述最大 500 字符。普通用户的 0 被归一为待审，不能自行批准。空草稿允许保存；发布必须有标题、正文，视频帖还必须有视频。

写入事务范围包括账号/帖子锁、幂等预约、帖子、媒体/标签、标签计数、版本、audit、事件、机审入队和可选管理员批准。外部机审 API 调用仍由既有 worker 在事务外执行。任何 SQL 异常传播并回滚，不吞掉审核记录失败。

幂等键通过可选 HTTP `Idempotency-Key`（1–128 个可打印 ASCII 字符）传入，按执行身份隔离。相同身份、键、目标和原请求 JSON 返回原结果；内容不一致返回 409。预约和结果同事务，失败允许用原键重试；并发真实测试证明仅创建一帖/一个版本。未携带键的创建仍视作独立投稿，不用“相同文字”吞掉合法新帖；现有前端未新增键生成器。审批即使没有幂等键，也由帖子锁与待审状态保证一次发布，重复审批保留原 409 语义。请求键本轮不自动过期；后续清理不能破坏约定的重试窗口。

## 4. 调用链与兼容性

普通用户创建/编辑/删除先接入共享服务并通过回归，再迁移管理员入口；最终调用关系：

```text
原 SSO / 原 JWT 中间件
  → 原 posts/admin 路由
    → publication-runtime.handler（身份、原响应格式）
      → publication.create/update/submit/approve/reject/remove
        → 单连接事务 + 版本/事件 + 原图文机审
既有机审 worker → 原共用 publish → publication.event（同事务）
```

迁移路由：用户 `POST /api/posts`、`PUT/DELETE /api/posts/:id`；管理员 `POST /api/admin/posts`、`POST /api/admin/posts-audit`、`PUT/DELETE /api/admin/posts/:id`、两种集合删除、帖子批准/拒绝；评论批准/拒绝改走事务服务。列表和详情保留原读实现及分页、分类、点赞/收藏组装。

成功 HTTP code、`code/message/data` 外壳及管理员 CRUD 原消息、无 data 的更新/单删、批量 `{deletedCount}` 均保留；普通创建 ID 保持数值，编辑 ID 保持请求路径字符串。普通创建/编辑 body、管理员图片字符串/对象别名与标签对象格式继续支持；更新未提供的媒体、标签、描述会保留，管理员部分更新可用。图片/视频上传响应不变。

必要的安全收紧：禁止管理员 JWT 写普通帖子入口；新引用拒绝第三方、未登记或不属于执行人的媒体；非法类型、长度、标签、分类返回 400/403；用户不能自行指定已发布/拒绝。管理员拒绝现在保留原文快照与原内容并标记不可公开，不再破坏性改写标题/正文或删除与其他帖子共享的标签。

兼容历史媒体采用“原帖保留引用”：已有图片/视频/封面、inline 图片可继续使用，不冒充推断上传者，也不把 unowned 历史对象自动认领。编辑旧帖不需要重新上传全部历史媒体；把历史文件加入另一帖则需要重新上传并取得明确归属。新管理员文件归属于管理员；管理员为用户代发仍保留原 user_id 作者模型，事件明确标注 admin。

视频更换/帖子删除时，仅在没有其他帖子、图片、inline 或头像引用时，在同一事务下线媒体入口；本地和 OSS 历史字节保留。仍有其他引用时继续可读，避免删除一帖损坏另一帖。媒体读取、缓存、Range、OSS 迁移/回退接口保持原实现。

## 5. 数据库迁移与恢复

新增四张基础表和一个 posts 字段注释变更，不建机器人业务表，不改现有主键、SSO 表或媒体对象路径。`niuren_schema_migrations` 由执行器创建，记录版本、文件名、SQL SHA-256、dirty/applied、完成时间。

迁移前取得 MySQL 命名锁；先验证整个已应用账本，缺文件、改名、改校验和、dirty、重复版本或倒插版本均停止。执行每份 DDL 前先持久写 dirty，全部成功才标 applied；后续文件在失败时不执行，成功版本重复运行不执行 SQL。

MySQL DDL 会隐式提交，不能宣称 SQL 失败自动回滚 schema。失败保留 dirty 并阻止启动和静默重跑；需在隔离恢复副本比对 schema、确认已完成的语句后，通过新的前向修复或经审核的恢复步骤处理账本，不能直接把 dirty 改成 applied。本轮未实施生产迁移，任何正式发布仍需遵守仓库发布流程。

新镜像 Docker 入口会先调用迁移器再加载 app。手动启动后端也应使用 `node niuren-publication-start.cjs`；单独核验/迁移为 `node niuren-migrate.cjs`。两者均使用显式配置的社区 MySQL；本轮仅通过隔离测试注入连接验证，未执行部署命令。

## 6. 自动化验证

最终执行：

- 既有 8 个社区回归文件 **154/154**，完整保留本仓库原测试，覆盖主站 SSO 协议、会话失效、管理桥接/归属、媒体本地/OSS、备份、机审、位置和私有配置。
- 新增服务 32、评论 5、迁移 7，共 **44/44**。合计 **11 文件、198/198**。
- 真实 **MySQL 8.0.46 + 生成后的 Express HTTP 路由，15/15 组**：迁移重复执行、status=3、用户/管理员 JWT 隔离、未审核内容权限、12 次并发幂等创建、8 次并发批准、编辑重新审核、媒体上传/归属、视频两种 payload/仅标题编辑、管理员 CRUD/批删、20 次并发评论审核计数、公开邮箱检查、真实 audit 异常全事务回滚、既有机审成功发布一次、校验和篡改和部分 DDL 失败停止、视频下线保留文件。
- 新增及修改的 JS/CJS/MJS、测试通过定向 ESLint；`git diff --check` 无误。未修改主站 Next.js 业务代码，因此没有用主站构建替代社区 API 验证。

复现单元回归：`npm run test:community-v1a`。

复现真实集成：先按既有准备流程生成源码并在生成的 express-project 安装锁定依赖；自行启动 **MySQL 8** 临时实例，使用 `--skip-networking --mysqlx=0`，socket 必须位于 `/tmp/niuren-community-v1a-*/mysql.sock`，再执行：

```bash
npm run test:community-publication-mysql -- /tmp/niuren-community-v1a-mysql/mysql.sock
```

该脚本不读取 `.env`，拒绝 TCP 数据库参数，只用指定测试 socket 创建随机 `niuren_v1a_test_*` 库，注入测试配置后才加载路由；结束删除该随机库与临时上传目录。没有生产配置回退。机审供应商返回由测试 client 注入，未调用真实付费审核 API；SSO 使用原协议/签名测试，没有向生产身份服务做在线探针。未声称完成线上登录或人工手机浏览器验收。

## 7. 遗留风险与 V1-B 前置条件

1. 独立管理员 SHA2 密码与 localStorage token 风险仍存在，按独立加固方案实施及验证；本轮没有悄然更改认证。
2. 历史无归属对象只可原帖保留；如需跨帖复用，先审计归属并设计显式媒体授权，不做猜测式批量认领。
3. 既有敏感词巡检、管理员通用评论 CRUD、认证申请审核等旧模块未统一重写；本轮处理的是评论审核批准/拒绝及帖子写路径。真实行锁回归证明所测并发场景，不能据此声称整个旧社区不存在死锁；数据库异常必须失败并回滚，可带原幂等键重试。
4. 新版本/事件/幂等账本持续增长，需明确保留期、备份、访问权限、清理与恢复演练；版本快照含未审核内容，不能开放查询给普通用户或日志平台。
5. 机审关闭、视频、动画或不支持内容继续人工审核；没有扩大自动发布支持范围，既有媒体缓存/签名 URL 失效窗口保留。
6. V1-B 前先设计独立服务凭据、scope、轮换/撤销、明确可投稿社区作者及媒体授权、限额和停机开关；service credential 必须独立于 user/admin JWT。再设计 bot 配置、任务去重/outbox、审核策略和人工接管，不能直接放开目前保留的 actor 枚举。
7. 正式启用前在备份恢复的隔离库演练迁移、故障恢复及回退，确认旧镜像兼容新增表；完成 SSO 浏览器/移动端、真实审核服务和存量媒体盘点验收后再进入发布审批。以上未替用户连接生产或发布。
