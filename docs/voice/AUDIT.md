# 牛棚语音 V1 开发前审计

## 开始时 git status --short

```text
 M .env.example
 M DEPLOYMENT.md
 M README.md
 M app/account.css
 M components/account-live-checkin.tsx
 M compose.yaml
 M docs/code-map.md
 M lib/database.ts
 M next.config.ts
 M package-lock.json
 M package.json
?? app/account/live-checkin-guide/
?? app/test/
?? deploy/kook/
?? deploy/postgres/032-mail-campaign-deliveries.sql
?? deploy/postgres/033-kook-private-voice-rooms.sql
?? docs/LIVE_CHECKIN_USER_GUIDE.md
?? docs/SHANGHAI_GROUP_MAIL_PLAN.md
?? docs/email-templates/
?? docs/kook/
?? lib/database-pool.ts
?? lib/kook/
?? scripts/build-shanghai-group-mail-runtime.mjs
?? scripts/kook-preflight.mjs
?? scripts/send-shanghai-group-mail.mjs
?? scripts/shanghai-group-mail-core.mjs
?? scripts/start-kook-test-db.mjs
?? tests/kook/
?? tests/shanghai-group-mail.test.mjs
?? tsconfig.kook.json
```

## 开始时 git diff --stat

```text
 .env.example                        |   17 +
 DEPLOYMENT.md                       |    5 +-
 README.md                           |    2 +
 app/account.css                     |    4 +
 components/account-live-checkin.tsx |    9 +-
 compose.yaml                        |    2 +
 docs/code-map.md                    |   15 +-
 lib/database.ts                     |   24 +-
 next.config.ts                      |   10 +
 package-lock.json                   | 1585 +++++++++++++++++++++++++++++++++--
 package.json                        |    8 +
 11 files changed, 1607 insertions(+), 74 deletions(-)
```

## 复用结论

- Node >=22（本机24）、Next.js 16 App Router、React19、TypeScript5.9；先阅读本机 Next Route Handler 指南。
- PostgreSQL17 + pg 原生SQL，无第二套ORM、SQLite或Redis。沿用 lib/database.ts 服务端 facade / database-pool.ts。迁移已有未提交032和033，新模型使用034，保留旧记录，不直接覆盖旧迁移。
- better-auth 邮箱OTP，auth_users/auth_sessions，accountSession/requireAccount；固定号绑定网站账号，不绑定KOOK。
- 管理页 /manage/*、ManageNav，API /api/manage/*；getCommentAdminIdentity 校验 Cloudflare Access JWT+邮箱；开发环境保持既有本地管理员策略。
- Route API 使用 nodejs、force-dynamic、NextRequest/NextResponse、zod、private/no-store、Origin校验、JSON与请求体大小限制、归一化错误。
- Nginx + Docker Compose + Next standalone / GHCR；无现有PM2。新增 worker 原已有 systemd 样例；不修改生产配置、不读取私有部署目标。
- 上一轮已有独立KOOK WebSocket worker、heartbeat/resume/sn数据库保存、HTTP Client、结构化日志、PostgreSQL advisory locks、定时维护。复用传输/客户端/锁，切换 worker 主职责为网站 voice_sessions 的生命周期；旧Card功能退出当前运行入口。
- 现有实时网站服务是上游SSE代理，无网站自有WebSocket服务。仍仅使用KOOK WebSocket，不实现Webhook。
- 定时任务：KOOK worker 顺序维护循环，每轮60秒；无独立cron/任务队列。
- 限流：Nginx 10r/s、ratings内存桶；认证数据库auth_request_limits/advisory事务锁和better-auth数据库限流。牛棚join/create用同一PostgreSQL方式实现独立防枚举桶及失败冷却，不用内存作为最终限制。
- 匿名能力：ratingDevice密码学随机+HMAC签名、HttpOnly/Secure/Lax；复用其浏览器身份用于限流。匿名管理额外随机manage_token只保存SHA256，不能用房间号或网站账号替代。
- 工作区已有页面/邮箱/配置及上一轮KOOK未提交修改。全部保留，不提交git，不执行生产迁移，不修改生产KOOK。

## KOOK能力依据

官方权限表：被动连接语音1048576；查看频道2048；主动连接32768；自由麦4194304。官方帮助说明频道Invite可经被动连接进入，不同于主动从列表连接。实现需读回覆写，最后用至少两个普通账号在PC/移动端实测隐私与直达；未通过不发布。

https://developer.kookapp.cn/doc/http/guild-role
https://help.kookapp.cn/65ea/50c8
