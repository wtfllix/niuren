# 社区管理员密码与令牌：独立加固兼容迁移方案

本文件是后续独立实施方案，本轮 V1-A 未修改管理员密码算法、登录协议、存储令牌或主站管理桥接。

当前：`bootstrap-admin.cjs` 与上游管理密码登录使用 SHA-256/SHA2；Vue admin store 与 bootstrap 把管理 access/refresh token 写入 localStorage。管理 SSO 以不可变主站 ID 白名单关联社区管理员，保留名 `niu_sso_*` 禁用密码登录，密码为随机不可用值；请求仍实时校验社区会话和主站授权。不能把这条通路改为本地密码登录，也不能把主站管理员角色或邮箱当成授权依据。

## A. 密码哈希分阶段迁移

1. 新增可空 `password_hash`、`password_scheme`、`password_migrated_at` 字段，不先删除旧 password。本方案选择 Node 原生异步 `crypto.scrypt`，每次随机盐，保存带版本的算法、N/r/p 参数、盐和派生值；基于隔离环境的部署机器基准确定内存/CPU 成本、maxmem 和登录并发限额，避免阻塞事件循环。保留既有运维密码的 32–128 字符范围，明确 UTF-8 字节上限，不静默截断；参数不从登录请求接受。
2. 优先验证新 hash；新 hash 存在后禁止退回 SHA2，避免旧 hash 成为绕过入口。仅未迁移账号可在一次正常密码登录中验证旧值，成功后用原明文计算新 hash，并以条件更新/行锁提交迁移，防止并发重置密码被旧登录覆盖；口令不写日志、消息、CLI 参数。
3. 管理 SSO 的保留管理员继续禁止密码登录，不做基于随机值的伪迁移；`/api/niuren/admin-session`、主站会话验证、主站 ID 白名单和 token 所属关系保持独立。
4. bootstrap 新建本地管理员改写新 hash；既有账号不由 bootstrap 重置。密码修改/重置统一写新 hash 并撤销旧会话。迁移完整前采用仍理解两种字段的兼容镜像作为回退目标，不能回退到只认识 SHA2 的旧镜像后继续开放密码入口。
5. 统计账号迁移覆盖率，安排残余账号重置，验证后再停用 legacy 验证；删除旧 hash 属于另一次经审核的迁移。

验收：老密码成功升级/失败不升级、并发登录只升级一次、重置与升级竞争、不可降级、长 UTF-8/边界密码、新旧管理员、SSO 保留名拒绝密码登录、主站白名单撤销立即失效、无凭据日志，以及兼容回退演练。

## B. 管理 Cookie 分阶段迁移

1. 新增独立管理会话 cookie，`Secure + HttpOnly + SameSite`，限定社区 host 与所需管理路径。推荐服务器端随机不透明会话，数据库存其摘要；若暂复用 JWT，也要保持撤销/过期校验。主站普通用户 cookie/token 和社区普通用户会话不挪用。
2. 同步调整反代 cookie path、管理登录、refresh、logout、`/api/niuren/admin-session` 与管理请求拦截器，使 SSO 签发新 cookie、前端只拿最小身份信息。所有 cookie 写操作增加同源 Origin/CSRF 校验，不能因为 SameSite 就省掉防护。
3. 先部署能验证两种管理凭据的服务端，再部署 cookie 前端；过渡期允许已有有效 Bearer 会话经一次受保护 exchange 换 cookie，验证原会话、SSO 来源与主站绑定。新旧凭据同时出现且身份不同要拒绝，不能悄然选择其中一个。
4. exchange 成功才清除旧 `admin_token`、`admin_refresh_token`、`admin_info`；旧刷新令牌随 exchange 撤销。新前端不再持久保存 token，页面刷新通过管理 session 查询恢复。普通 `/api/posts` 等仍使用原普通用户身份，不因处于 /admin 页面而附加管理 cookie权限。
5. 观察兼容期与未迁移会话数，到期撤销剩余旧凭据并关闭管理 Bearer 通路。回退版本必须理解 cookie，不能以恢复 localStorage 敏感令牌作为回退流程。

验收：主站 SSO 首次/再次进入管理页、普通用户与管理员并行登录、刷新/登出/过期/主站撤销、多标签页、历史 localStorage exchange、跨站 CSRF、重复 exchange、不同身份凭据冲突、浏览器脚本无法读取 HttpOnly token、管理页调用公开 API 的身份，以及移动端/Safari cookie 行为。先完成隔离环境和浏览器测试，再按仓库正式发布流程推进。
