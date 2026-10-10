# KOOK V1 开发前审计

以下状态在本轮编写代码前执行并记录。现有改动保留，不自动提交。

## git status --short

```text
 M .env.example
 M DEPLOYMENT.md
 M README.md
 M app/account.css
 M components/account-live-checkin.tsx
 M compose.yaml
 M docs/code-map.md
 M next.config.ts
 M package-lock.json
 M package.json
?? app/account/live-checkin-guide/
?? app/test/
?? deploy/postgres/032-mail-campaign-deliveries.sql
?? docs/LIVE_CHECKIN_USER_GUIDE.md
?? docs/SHANGHAI_GROUP_MAIL_PLAN.md
?? docs/email-templates/
?? scripts/build-shanghai-group-mail-runtime.mjs
?? scripts/send-shanghai-group-mail.mjs
?? scripts/shanghai-group-mail-core.mjs
?? tests/shanghai-group-mail.test.mjs
```

## git diff --stat

```text
 .env.example                        |    2 +
 DEPLOYMENT.md                       |    5 +-
 README.md                           |    2 +
 app/account.css                     |    4 +
 components/account-live-checkin.tsx |    9 +-
 compose.yaml                        |    2 +
 docs/code-map.md                    |    7 +-
 next.config.ts                      |   10 +
 package-lock.json                   | 1585 +++++++++++++++++++++++++++++++++--
 package.json                        |    2 +
 10 files changed, 1577 insertions(+), 51 deletions(-)
```

## 技术与架构结论

- package.json 声明 Node >=22；本机 v24.16.0；Next.js 16 App Router、React 19、TypeScript 5.9、ES modules。
- 数据层是 PostgreSQL + pg 原生 SQL；没有独立 ORM、SQLite 或 Redis。迁移位于 deploy/postgres，当前已有未提交 032。
- lib/database.ts 原先以 server-only 限制使用；本轮将相同连接实现提取到 database-pool.ts，Next facade 与 worker 共同复用，连接参数保持不变。
- 未发现统一后台任务队列、cron、WebSocket worker 或 KOOK 代码；弹幕实时功能由上游 SSE 提供。选择独立 Node WebSocket worker，定时扫描持久状态；不放在 Next Route Handler。
- 环境变量使用 process.env、.env.example、Node --env-file/process.loadEnvFile；现有 runtime-config.ts 是网站生产启动规则，无通用 env parser。KOOK 使用已有 zod 校验其配置，错误只报告键名。
- lib/danmu/client.ts 为弹幕专用 fetch client，无全局通用 client。KOOK 复用原生 fetch、AbortSignal timeout、归一化错误的风格，独立封装官方 API。
- 无统一 logger；增加仅允许固定字段的 JSON console 日志，不输出原始异常/请求/响应/网关 URL。
- Vitest 已有 server-only mock；本轮增加隔离 embedded-postgres 集成测试，复用已有开发依赖，无新增运行依赖。
- 先阅读 docs/code-map.md、数据库/弹幕 client/运行配置、脚本与 compose，以及本机 Next Route Handler 指南。此功能不新增网站页面或 webhook。
- 不读取或修改生产部署目标；不自动运行生产迁移，不操作生产 KOOK，不提交 git commit。
