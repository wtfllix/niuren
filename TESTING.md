# 本地开发与测试指南

本文记录本项目完整的本地开发环境搭建、日常启动和验证流程。已经完成首次搭建时，直接执行“日常启动”即可，不需要重新安装依赖或执行数据库迁移。

## Brand V1 测试预算与 QUICK（V1.1）

本节适用于品牌工作树。先读 [效率治理说明](docs/testing/EFFICIENCY_V1_1.md) 与 [故障索引](docs/testing/KNOWN_ISSUES.md)。迭代默认 L1/QUICK，冻结后定向，最终每套完整矩阵原则上一轮。

| 入口 | 快速命令 | 完整命令 | 地址/服务 | 身份与副作用 |
| --- | --- | --- | --- | --- |
| 移动布局 V2 | `QUICK=1 npm run test:brand-mobile-layout` | `PHASE=after npm run test:brand-mobile-layout` | `HOME_REVIEW_URL`，默认 `http://127.0.0.1:3100`；需已有匹配 Brand V1 的服务 | 内置模拟账号/访客；不点击真实签到或购买；不自建数据库；截图/度量写 artifacts |
| multipage | `QUICK=1 npm run test:brand-multipage-ui` | `npm run test:brand-multipage-ui` | 同上；只复用，不自动启动/重启 | 复用已有 API fixtures；登录/游客等专项独立 Context；完整保留 before/after 图 |
| 预算与 V1 回归 | `npm test -- tests/brand-test-budget.test.mjs tests/testing-preflight.test.mjs` | 不要求运行全项目测试 | 无 Web/数据库；V1 HTTP 回归需本地监听权限 | 临时 HTTP 服务自动关闭 |

QUICK 默认 390/1440 × home/danmu/ranking，零常规截图。`ROUTES`、`WIDTHS`、`CHECKS` 可定向筛选；例如 `QUICK=1 ROUTES=stats WIDTHS=390 CHECKS=layout npm run test:brand-mobile-layout`。筛选结果不是完整回归。失败后先复现该单元，不重跑全矩阵。未改变环境权限时不重复失败启动命令。

两个脚本默认验证完成态；只有显式 `PHASE=before` 才记录移动布局基线，不能把基线采样报告为完成态通过。QUICK 始终验证完成态。`DIAGNOSTIC_SCREENSHOTS=1` 可启用失败截图。

Preflight 复用 V1 的 `scripts/testing/preflight.mjs`：本地 origin、HTTP/类型和品牌响应契约不符立即失败，不添加浏览器权限绕过参数、不输出密钥。服务环境变量缺失应查真实配置，不用测试 fixture 冒充真实环境。

## 首次搭建

### 1. 前置要求

- Node.js `22` 或更高版本（项目当前也可在 Node.js `24` 上运行）
- npm（随 Node.js 安装）
- 能访问团队内网 PostgreSQL 测试库

确认版本：

```bash
node --version
npm --version
```

### 2. 安装项目依赖

在仓库根目录执行：

```bash
npm ci
```

`npm ci` 会严格按照 `package-lock.json` 安装依赖。只有首次拉取、切换到依赖有变化的分支，或依赖目录损坏时才需要重新执行。

安装预测页面 UI 检查所需的 Chromium：

```bash
npx playwright install chromium
```

### 3. 配置本地环境变量

开发环境连接 `10.0.0.76:5432` 上的 PostgreSQL `dify` 数据库。账号、密码和完整连接串只保存在本地 `.env.local`，不得提交到仓库或出现在公开截图、日志和文档中。
评分、访客统计、留言、账号和赛事预测等数据库功能共用这一个 `DATABASE_URL`，不需要分别配置其他数据库连接。

```text
host: 10.0.0.76
port: 5432
user: <测试数据库用户>
password: <测试数据库密码>
database: dify
```

在本地 `.env.local` 中配置：

```dotenv
DATABASE_URL=postgresql://<用户>:<密码>@10.0.0.76:5432/dify
DATABASE_SSL=false
AUTH_ENABLED=true
BETTER_AUTH_URL=http://localhost:3000
BETTER_AUTH_SECRET=<使用 openssl rand -hex 32 生成的本地密钥>
AUTH_DEV_OTP=123456
```

`.env.local` 已被 Git 忽略，不要将完整连接串复制到会公开的配置文件或构建日志中。

Next.js 开发环境按 `.env.development.local`、`.env.local` 的顺序读取变量，先出现的值优先。如果两个文件包含同名配置，请确认 `.env.development.local` 没有覆盖上面的测试配置。尤其应保证开发时最终生效的 `BETTER_AUTH_URL` 是 `http://localhost:3000`。

开发环境已启用固定验证码 `123456`。登录时仍需填写有效邮箱并先请求验证码；固定验证码只能用于本地开发，生产环境禁止配置 `AUTH_DEV_OTP`。

### 4. 检查数据库

预测、账号头像、荣誉、每日打卡、居民身份与牛棚住址功能依赖 `auth_users`、`auth_sessions` 以及 Migration 014 至 024。首次使用空的专用测试库时，应按文件名顺序执行 `deploy/postgres/001-*.sql` 至 `024-account-niu-address.sql`。

如果该数据库已经承载其他应用，执行迁移前必须先确认表名不会冲突并完成备份。不要直接在未知状态的共享数据库中批量执行迁移。

仅检查连接：

```bash
PGPASSWORD='<测试数据库密码>' psql \
  --host=10.0.0.76 \
  --port=5432 \
  --username=<测试数据库用户> \
  --dbname=dify \
  --command='SELECT current_database(), current_user, NOW();'
```

检查预测表是否已经存在：

```bash
PGPASSWORD='<测试数据库密码>' psql \
  --host=10.0.0.76 \
  --port=5432 \
  --username=<测试数据库用户> \
  --dbname=dify \
  --command="SELECT to_regclass('public.auth_users'), to_regclass('public.auth_sessions'), to_regclass('public.auth_user_avatars'), to_regclass('public.user_honors'), to_regclass('public.user_honor_display'), to_regclass('public.user_checkins'), to_regclass('public.tournaments'), to_regclass('public.group_predictions'), to_regclass('public.group_results'), to_regclass('public.prediction_stages'), to_regclass('public.user_event_scores'), to_regclass('public.group_standings');"
```

查询结果中的表名都不是 `null`，只表示开发所需的表已经存在。还需检查 Migration 023 和 024 增加的账号字段：

```bash
PGPASSWORD='<测试数据库密码>' psql \
  --host=10.0.0.76 \
  --port=5432 \
  --username=<测试数据库用户> \
  --dbname=dify \
  --command="SELECT column_name, data_type, is_nullable FROM information_schema.columns WHERE table_schema='public' AND table_name='auth_users' AND column_name IN ('selected_resident_status_id', 'niu_address') ORDER BY column_name;"
```

应返回两行，两个字段的类型均为 `text` 且均允许 `NULL`。表存在但任一字段缺失时，登录后的 `/api/account` 会返回 503，首页也无法显示账号头像。先备份 `auth_users`，再仅执行缺失的迁移；不要重复批量执行迁移。

## 日常启动

除非依赖或环境配置发生变化，平时只需在仓库根目录执行：

```bash
npm run dev
```

看到 `Ready` 后，保持该终端运行并打开：

- 用户页面：<http://localhost:3000/games/shanghai-2026-group>
- 管理页面：<http://localhost:3000/manage/shanghai-2026>

停止开发服务器时，在运行它的终端按 `Ctrl+C`。

## 功能验证

如果用户页面提示“预测服务暂时无法读取”，表示 `DATABASE_URL` 无法连接，或者数据库尚未完成所需迁移；这与赛事是否已经配置分组无关。

建议依次验证：

1. 未登录访问用户页面，可以浏览赛事信息但不能提交。
2. 在管理页面配置四个小组、未来截止时间并发布赛事。
3. 登录后分别保存 A、B、C、D 组预测，刷新页面确认预测仍存在。
4. 修改某一组预测，确认该组仍只有一条记录且参与人数不增加。
5. 将截止时间设到测试边界，确认截止时刻前可保存、截止时刻及之后被服务端拒绝。
6. 截止后录入四组赛果，确认总分在 `0–12` 之间且两支晋级队伍顺序猜反时得到 2 分。

当前测试数据库已预置一套非官方测试分组并发布，截止时间为北京时间 `2026-09-24 00:00`。正式上线前必须用官方分组和首场比赛时间替换。

## 自动检查

基础检查可以在任意终端执行：

```bash
npm run lint
npm run typecheck
npm test
```

预测与每日打卡 UI 检查不会自动启动 Web 服务。先保持 `npm run dev` 运行，再在另一个终端执行：

```bash
npm run test:prediction-ui
npm run test:checkin-ui
```

生产构建检查不要求开发服务器保持运行：

```bash
NEXT_PUBLIC_SITE_URL=https://example.com ALLOW_MISSING_AUDIO_FILES=true npm run build
```

完整通过标准：

- `npm run dev` 显示 `Ready`，两个页面均可打开
- lint、typecheck、Vitest、预测 UI 和每日打卡 UI 检查均以退出码 `0` 结束
- 生产构建成功完成

## 常见问题

- `EADDRINUSE: address already in use`：3000 端口已有服务。先复用已有服务，或停止旧进程后重新运行 `npm run dev`。
- `ERR_CONNECTION_REFUSED`：通常是运行 UI 检查前没有启动 `npm run dev`。
- `预测服务暂时无法读取`：检查内网/VPN、`DATABASE_URL`、`DATABASE_SSL` 和数据库表是否齐全。
- 登录回调到了其他主机：检查 `.env.development.local` 是否覆盖了 `BETTER_AUTH_URL=http://localhost:3000`，修改后重启开发服务器。
- Chromium 未安装：执行 `npx playwright install chromium` 后重试 UI 检查。
- 环境变量刚修改但没有生效：停止并重新启动 `npm run dev`；Next.js 不会为所有环境变量变更自动重启进程。
