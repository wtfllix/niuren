# 小牛书机器人系统 V1-B：人工草稿审核与安全发布

> 本文保留历史实现记录。当前机器人已改为推送/保存后直接发布，无需机审或人工审核；现行流程、存量草稿及迁移007见 `COMMUNITY_V1C.md`。

> 后续 n8n 精简已移除独立运行设置页，并加入 `/api/internal/bot-content`。当前页面、凭据和运行方式以 `COMMUNITY_V1C.md` 为准。

承接未提交的 V1-A 工作区；未重置、撤销或提交已有工作。V1-A 两份交付文档已阅读，用户确认没有独立的“前置机器人技术审计报告”，本轮以明确开发约束、V1-A 交付和当前源码检查为依据。未连接生产数据库、未创建运营机器人、未开启生产发布、未部署。

## 管理员人工审批补充（2026-11）

机器人草稿现在支持两条审批路径：机审通过后按原流程批准，或由受信任的主站管理员填写原因并点击“人工审批通过”。草稿未检测、机审关闭、检测服务异常或检测到风险时，均可人工检查后批准；人工批准后仍须点击“发布当前版本”。已驳回草稿须先保存新版本。

人工审批使用原 `POST /api/admin/bot-drafts/:id/approve`，显式传入 `manual_override: true`、非空 `remark`（最多500字）与当前 `revision_id`。默认不传此字段时，仍要求机审 clean。前端提供原因输入和确认弹窗；权限仍由主站管理桥接和白名单校验，外部 Workflow 无审批权限。

新增 `006-bot-manual-review.sql`，在审核记录保存人工放行标记、图文证据摘要和策略摘要。原始机审结果保持原样，审计记录使用 `draft.manual_approved`，发布日志记录审批方式。修改并保存新版本会使旧批准失效；发布/恢复时再次验证内容、媒体字节和策略，失效须保存新版本再审批。人工可审核 GIF/动画图片，但文件完整性、媒体归属、下线状态、分类、全局暂停、账号启停及配额校验仍执行，视频仍不支持。

以下原 V1-B 交付记录中“机审不可绕过”的表述，已由本补充所述的显式管理员人工审批机制更新。迁移随标准社区启动流程执行；本次代码变更未部署。

验证入口：`npm test -- tests/community-bot-manual-review.test.mjs` 覆盖人工放行、原因/权限/版本校验、配额和暂停、内容/策略变化及 GIF 文件完整性；`npm run test:community-bots-mysql -- <socket> --ui` 包含隔离 MySQL/HTTP 与真实后台抽屉的人工审批、取消确认、发布验证。后者要求 TESTING.md 中的本机依赖与执行权限。

## 1. 使用方法与默认状态

通过原管理登录页的主站管理桥接进入社区，侧栏“机器人管理”下有三个页面：

1. `/admin/bots`：创建账号、编辑昵称/简介、上传头像、设置默认分类、启停、查看发布记录、退役。新账号始终停用，创建请求带 `enabled=true` 也不会启用。
2. `/admin/bot-drafts`：选择机器人，填写标题/正文、启用的现有分类、标签、上传配图/描述，保存独立草稿。支持预览和版本对比。
3. `/admin/bot-settings`：设置全局暂停与北京时间每日限额，查看操作日志。初始 `pause_all=true`、`pause_auto_publish=true`、`default_review_required=true`，总配额20、单机器人5；0表示禁止发布。

本版本不支持无人值守发布。`pause_auto_publish` 与 `default_review_required` 固定开启，服务端拒绝关闭。要手动验证发布，需在明确操作后启用该机器人、取消全局暂停、保存并送审当前草稿，通过图文安全检测后点击批准，再点击发布。暂停不会阻止管理员准备草稿，但始终阻止新帖子发布。

本轮只在随机临时数据库内创建过测试账号，测试结束已删除测试库。以上操作说明不表示已部署可在线使用。

## 2. 身份与权限安全模型

- `niuren_bot_accounts.user_id` 是可信身份来源，唯一关联社区 `users`，不依赖 `users.verified`。
- 机器人用户创建时 `password=NULL`、`email=NULL`、`verified=0`；不创建 user_sessions、admin 或长期服务令牌。`is_active` 保持正常，使公众仍可访问主页、关注和评论；能否发布由机器人自己的 enabled/retired 字段决定。
- 社区认证中间件显式排除机器人，即使数据库内被塞入旧会话也不能认证；SSO callback 在签发会话前检查注册表，拒绝映射到机器人。主站 Better Auth 和普通用户 SSO 协议不变。
- 机器人 API 除原认证外，还要求管理 JWT 的主站桥接标记。业务层再次从 admin_sessions、niuren_sessions、niuren_accounts、真实活跃主站映射用户与白名单校验权限；独立本地密码管理员、普通用户、伪造昵称/正文属性均不能使用这些 API。主站会话失效继续由原桥接实时拒绝。
- 角色预留 owner/reviewer/operator/viewer。V1-B 没有不安全的角色分配入口，仅已验证的白名单主站管理员拥有 owner；所有变更都由服务端权限检查，菜单隐藏不构成安全边界。
- 发布时只在服务端事务内签发内存中的 WeakMap 执行能力，绑定实际连接、机器人、作者、人工管理员和用途；用完即撤销。它不能复制、序列化或从 JWT、请求正文创建，也没有机器人网络登录/服务凭据接口。
- V1-A `publication` 增加可选机器人能力和外层事务适配，沿用原校验、版本、帖子/audit/标签/媒体写入与共用批准函数。普通用户/管理员原接口调用保持兼容，原 V1-A 单测不作删减。
- 普通/通用管理员帖子创建、编辑、审核不能指定机器人作者绕过草稿。原人工审核和机审的底层发布函数也有机器人权限检查。通用用户资料编辑、管理员用户/会话 CRUD 不允许修改机器人或创建其登录会话；对公开账号 ID 和数字 ID 都保护。
- 退役不可通过机器人接口恢复，保留作者、帖子、版本、审计和官方标签；账号 FK 阻止通用删除级联破坏历史。

没有增加自动点赞、自动评论、主动私信或主站荣誉资格。官方标识由后端 SQL 对注册表 `EXISTS` 生成，经原帖子 transformer 传递；前端使用独立 Bot 图标与“官方机器人”，不借用普通认证/荣誉勋章，也不把 verified 当作机器人证据。普通用户提交 `official_bot=1` 不会生效。

## 3. 草稿状态与版本

状态为 `draft / awaiting_review / approved / publishing / published / rejected / failed / paused / superseded`。

| 当前状态 | 操作与下一状态 | 约束 |
| --- | --- | --- |
| 新建 | draft | 允许空稿，保存时统一校验字段和媒体 |
| draft | 保存 → 新版本 draft | 旧版本记录 superseded，旧审批不继承 |
| draft / awaiting_review | 送审/重试检测 → awaiting_review | 正文、标题、分类必须合法；检查在事务外进行，结果写回前再查版本 |
| awaiting_review | 批准 → approved；驳回 → rejected | 批准须已有当前版本、当前策略的 clean 检测；重复同决定返回原状态 |
| approved / rejected / paused / failed / awaiting_review | 编辑 → 新版本 draft | 必须携带当前 revision；清除审核人、检测与批准资格 |
| approved | 发布 → publishing → published | 同一数据库事务，外部只能看到完整成功结果 |
| approved | 暂停/配额阻止 → paused | 不写正式帖子；须管理员显式恢复 |
| approved | 发布事务异常 → failed | 正式帖子事务完整回滚，另记失败状态；无自动重试 |
| paused / failed | 手动恢复 → approved | 当前版本仍有有效批准、文件和策略检测；不能恢复退役账号 |
| published | 查看 | 不可编辑或重复创建帖子；重复发布返回原 post_id |
| 旧版本 | superseded | 保留内容和历史审核，不再能发布 |

每次保存生成 UUID revision、标题/正文/分类、完整媒体/标签 body、规范化内容 SHA-256、创建人和微秒创建时间；审核记录关联精确 revision。MySQL JSON 会重排对象键，机器人摘要使用递归键排序的规范 JSON，数组顺序仍参与摘要，避免错误继承或错误失效。

页面对比“上一个审核版本；无审核时上一保存版本”与当前版本。未保存内容不能送审/批准/发布。已有安全正文使用原过滤器；未保存预览用文本展示，不直接渲染原始 HTML。

## 4. 人工与图文安全门

`管理员保存 → 提交当前 revision → 原图文检测 → 人工批准当前 revision → 手动发布 → V1-A 统一服务 → 机器人发布关联`。

独立草稿不进入 posts，因此未审草稿不会被原帖子 feed 或机审 worker 意外公开。`moderation.checkDraft` 复用原检测的供应商 client、文本分块、全部配图、登记元数据、文件 SHA-256、动画和不支持内容处理；不会为人工批准伪造 clean。检测关闭、供应商异常、风险、格式不支持均不能批准。

V1-B 只提供图文草稿；视频、动画及无法安全检测的内嵌媒体不扩大自动支持范围。原普通视频帖子及编辑功能保持 V1-A 实现。

新媒体仍通过原媒体上传器和限流器，随机文件名、字节限制、格式嗅探、登记与 OSS/local 协议不变。管理页使用受保护的 `/api/admin/bot-media/single`，避免在普通上传路径误用管理令牌；令牌来源仍是原管理请求层，没有新增存储。保存/头像更新时，仅可将该管理员自己上传的有效媒体显式登记给机器人，其他管理员可继续使用已授权给该机器人的文件，不能将普通用户媒体拿来发布。

批准和发布都会再次核对检测摘要、当前策略及实际文件；文件字节被换、媒体被下线或策略变化均阻止发布。检测在事务外运行；完成时若草稿已编辑/处理，旧结果不能写回当前批准。

## 5. 发布事务、暂停与配额

发布首先锁单例运行设置行，再验证主站管理员、草稿当前版本和机器人状态。确认当前版本批准、内容/分类启用、媒体归属与安全结果后，按北京时间 quota_day 统计全局和每机器人配额。

同一事务内：

1. 标记 publishing，创建一次性机器人执行能力。
2. 通过 `publication.createInTransaction` 创建帖子、V1-A 内容版本、audit、标签/媒体关联与机审队列；经原 `approveInTransaction` 共用发布函数批准。
3. 写入唯一的 draft/revision/post/idempotency 发布关联，标记 published，并记实际人工发布人与审核人。
4. 提交前再次读全局 pause_all；所有写入一起提交。

幂等键由服务端 `bot:<draft_id>:<revision>` 生成，用户不能替换。draft、revision、post、key 均有唯一约束；重复/并发请求返回同一帖子。审核不是 JWT 冒充，帖子版本执行身份为 bot_service，管理操作日志记录真实管理员。

暂停、设置更新与发布竞争同一行锁：暂停提交后，随后获得锁的发布必定看到暂停。已经先取得锁的事务可能在暂停提交前完成，不能把“点击暂停的时间”解释为数据库已完成暂停。限额统计和写入也在同一锁内，多个管理员/进程不能并发超额。

任何 SQL 错误，包括在帖子已写后写发布关联失败，都会回滚全部正式内容；失败/暂停状态另开受保护事务记录，只在同一 revision 仍 approved 时更新，不覆盖并发修改或成功发布。

## 6. 数据库迁移

新增 `deploy/community/migrations/003-bots.sql`，沿用 V1-A 命名锁、版本账本、SHA-256、dirty 检测和启动前迁移；原 001/002 文件保持不变。

| 表 / 字段 | 用途 |
| --- | --- |
| categories.is_enabled | 默认1，机器人仅可选存在且为1的分类；普通用户原分类逻辑不变 |
| niuren_bot_accounts | 可信身份、默认分类、启停/退役、创建者 |
| niuren_bot_drafts | 当前版本指针、状态、创建/审核人、错误与时间 |
| niuren_bot_draft_revisions | 不可变正文快照、状态、内容与检测摘要、策略和时间 |
| niuren_bot_reviews | 精确版本的唯一人工决定、备注、审核人 |
| niuren_bot_publications | 唯一发布关联、幂等键、配额日、发布人和时间 |
| niuren_bot_settings | 默认暂停、固定人工模式、限额与乐观锁 version |
| niuren_admin_audit_log | 创建/更新/启停/退役、媒体授权、保存/替换/检测/审核/发布/暂停/失败日志 |
| niuren_bot_media | 管理员上传者对机器人的显式媒体授权 |

没有种子机器人、任务调度、外部采集或 AI Token 计费表。MySQL DDL 失败会保留 dirty 并阻止启动；不要手改已应用 SQL 或仅清 dirty 跳过恢复。启动/发布程序仍走原仓库流程，本轮未对生产执行。

## 7. API

以下均要求原主站管理桥接与服务端授权，无机器人 JWT。请求/响应复用原 `code/message/data` 管理协议；列表分页30条。更新/送审/审核/发布必须携带 `revision_id`。

| Method | /api/admin 下的路径 | 作用 |
| --- | --- | --- |
| GET / POST | /bots | 列表 / 创建停用机器人 |
| PUT | /bots/:id | 昵称、简介、avatar、默认分类、enabled |
| POST | /bots/:id/retire | 不可逆退役，保留历史 |
| GET | /bots/:id/publications | 正式发布记录 |
| GET | /bot-options | 启用分类、未退役机器人、当前权限与人工模式 |
| GET / POST | /bot-drafts | 分页列表 / 新建 `{bot_id, body}` |
| GET / PUT | /bot-drafts/:id | 详情、版本/审核对比 / 保存新版本 `{revision_id, body}` |
| POST | /bot-drafts/:id/submit | 送审并调用原图文安全检测 |
| POST | /bot-drafts/:id/approve | 批准精确版本，可带 remark |
| POST | /bot-drafts/:id/reject | 驳回精确版本，可带 remark |
| POST | /bot-drafts/:id/publish | 人工发布，重复返回同一 post_id |
| POST | /bot-drafts/:id/resume | 人工恢复失败或暂停的已批准版本 |
| GET / PUT | /bot-settings | 查看 / 更新暂停与配额，需携带 version |
| GET | /bot-audit | 分页操作日志 |
| POST | /bot-media/single、/bot-media/multiple | 复用原图片上传和归属登记 |

body 可包含 title、content、category_id、tags（字符串数组）、images（URL数组）、imageDescriptions（URL到描述）。服务端不接受指定已审核状态、审核人、发布人、官方标识、bot_service 声明或绕过配额/检测参数。

## 8. 修改文件（相对 V1-A）

新增：

- `deploy/community/migrations/003-bots.sql`
- `deploy/community/bots.cjs`、`bots-runtime.cjs`、`bot-authority.cjs`、`apply-bots.mjs`
- `deploy/community/bots-ui/{BotAccounts.vue,BotDrafts.vue,BotSettings.vue,OfficialBotBadge.vue,bot-api.js,bot-admin.css}`
- `tests/community-bots.test.mjs`
- `scripts/check-community-bots.mjs`
- `docs/COMMUNITY_V1B.md`

增量修改：

- `deploy/community/publication.cjs`：抽出原校验为可复用 prepare，适配外层事务、规范摘要与内部能力；原用户/管理员通路保留。
- `deploy/community/publication-runtime.cjs`、`moderation-runtime.cjs`：注入同一内部能力实例与发布保护。
- `deploy/community/moderation.cjs`：复用检查实现提供 draft safety/evidence，增加底层机器人发布门；普通内容原行为保留。
- `scripts/prepare-community.mjs`：生成/打包新适配、页面、迁移，仍锁定原上游归档。
- `scripts/check-community-publication.mjs`：只调整新增迁移后的版本计数与注入失败迁移序号，保留原15组检查。
- `package.json`、`docs/code-map.md`：测试入口与稳定导航。

生成目录还会改变现有 AdminLayout、路由、CrudTable 的可选批删开关、后台路由挂载、用户/会话保护、SSO 回调、公开 SQL 字段、帖子 transformer、主页/卡片官方标识。这些更改均由 apply-bots 在固定上游中生成，不以手工改 `.local` 作为交付。

## 9. 验证

命令：

```bash
npm run test:community-v1b
npm run test:community-publication-mysql -- /tmp/niuren-community-v1a-mysql/mysql.sock
npm run test:community-bots-mysql -- /tmp/niuren-community-v1a-mysql/mysql.sock --ui
```

MySQL 脚本拒绝生产 URL/TCP 参数、仅接受专用 `/tmp` socket，创建随机测试库，注入测试配置后才加载社区源码；主站会话验证使用本机临时 HTTP 服务，图文检查注入测试供应商结果，不调用生产 SSO 或付费机审。结束清理测试库/媒体/浏览器服务。浏览器屏蔽非127.0.0.1请求。

V1-A 原198项保留；新增29项，合计 **12文件227项**。V1-A 原15组真实 MySQL/HTTP 集成通过；V1-B 新增 **18组**（包括浏览器完整闭环），使用 MySQL 8.0.46，覆盖登录/SSO/JWT、启停/退役、版本审核、并发幂等、回滚、暂停竞态、配额、图片归属/内容安全、旧策略/变更字节、徽章伪造及原管理审核兼容。Vue生产构建通过，定向 ESLint 与 diff 检查通过。

浏览器验收复用实际页面/后台API：创建停用机器人、保存草稿、送审/批准/发布；验证手机设置与主题切换、主页/帖子卡片 Bot 标识、本地密码管理员被拒绝。截图和结果位于忽略目录 `.local/community/v1b-checks/`。这不替代正式环境的外部供应商、OSS 和真实主站端到端验收。

## 10. 风险与 V1-C 前置条件

- 原管理员密码 SHA2/localStorage 风险仍按独立加固方案处理；本轮只使用原有主站管理会话，没有新密码登录或长服务令牌。Cookie迁移需要独立兼容回归。
- 机审关闭时只能保存/送审待办，不能批准或发布。实际启用前需验证真实供应商、必需媒体范围、OSS读取与费用；测试假结果不能作为真实内容审核结论。
- 人工送审同步调用检查；大稿/多图检测可能较慢，请求中断时刷新确认状态，无自动重试/调度。V1-C 若引入任务队列，应保留版本/租约、去重、人工接管与当前强制安全门。
- 历史版本、日志、媒体授权和幂等记录增长，需要制定保留期、最小访问权限与备份/恢复方案；未经批准不能把未审内容公开到日志平台。
- 目前只有可信主站管理员全权限；不能把预留角色枚举当作已实现细粒度分配。V1-C 权限管理需单独设计并做服务端回归。
- 如果 V1-C 引入真正的外部服务调用，须设计独立凭据、scope、轮换/撤销、速率/费用上限；不能把当前内部 WeakMap 能力改成接受普通/admin JWT 的机器人身份。
- 正式发布前在恢复副本演练003迁移、dirty故障恢复、旧镜像回退及存量媒体，确认部署仍默认暂停/机器人停用，再按仓库发布流程审批。没有生产机器人或自动发布的隐含授权。
