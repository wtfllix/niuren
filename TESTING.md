# 测试指南

## 上海冠军赛小组赛预测

### 内网测试数据库

使用团队提供的 PostgreSQL 开发实例。连接信息只保存在本地 `.env.local`，不得提交到仓库或出现在公开截图、日志和文档中。

```text
host: <测试数据库地址>
port: 5432
user: <测试数据库用户>
password: <测试数据库密码>
database: <测试数据库名>
```

在本地 `.env.local` 中配置：

```dotenv
DATABASE_URL=postgresql://<用户>:<密码>@<地址>:5432/<数据库名>
DATABASE_SSL=false
AUTH_ENABLED=true
BETTER_AUTH_URL=http://localhost:3000
BETTER_AUTH_SECRET=<使用 openssl rand -hex 32 生成的本地密钥>
AUTH_DEV_OTP=123456
```

`.env.local` 已被 Git 忽略，不要将完整连接串复制到会公开的配置文件或构建日志中。

开发环境已启用固定验证码 `123456`。登录时仍需填写有效邮箱并先请求验证码；固定验证码只能用于本地开发，生产环境禁止配置 `AUTH_DEV_OTP`。

### 数据库准备

预测功能依赖 `auth_users`、`auth_sessions` 以及 Migration 014 至 019。首次使用空的专用测试库时，应按文件名顺序执行 `deploy/postgres/001-*.sql` 至 `019-champions-coin-thresholds.sql`。

如果该数据库已经承载其他应用，执行迁移前必须先确认表名不会冲突并完成备份。不要直接在未知状态的共享数据库中批量执行迁移。

仅检查连接：

```bash
PGPASSWORD='<测试数据库密码>' psql \
  --host=<测试数据库地址> \
  --port=5432 \
  --username=<测试数据库用户> \
  --dbname=<测试数据库名> \
  --command='SELECT current_database(), current_user, NOW();'
```

检查预测表是否已经存在：

```bash
PGPASSWORD='<测试数据库密码>' psql \
  --host=<测试数据库地址> \
  --port=5432 \
  --username=<测试数据库用户> \
  --dbname=<测试数据库名> \
  --command="SELECT to_regclass('public.tournaments'), to_regclass('public.group_predictions'), to_regclass('public.group_results'), to_regclass('public.prediction_stages'), to_regclass('public.user_event_scores'), to_regclass('public.group_standings');"
```

### 启动与验证

```bash
npm run dev
```

打开：

- 用户页面：<http://localhost:3000/games/shanghai-2026-group>
- 管理页面：<http://localhost:3000/manage/shanghai-2026>

如果用户页面提示“预测服务暂时无法读取”，表示 `DATABASE_URL` 无法连接，或者数据库尚未完成所需迁移；这与赛事是否已经配置分组无关。

建议依次验证：

1. 未登录访问用户页面，可以浏览赛事信息但不能提交。
2. 在管理页面配置四个小组、未来截止时间并发布赛事。
3. 登录后分别保存 A、B、C、D 组预测，刷新页面确认预测仍存在。
4. 修改某一组预测，确认该组仍只有一条记录且参与人数不增加。
5. 将截止时间设到测试边界，确认截止时刻前可保存、截止时刻及之后被服务端拒绝。
6. 截止后录入四组赛果，确认总分在 `0–12` 之间且两支晋级队伍顺序猜反时得到 2 分。

当前测试数据库已预置一套非官方测试分组并发布，截止时间为北京时间 `2026-09-24 00:00`。正式上线前必须用官方分组和首场比赛时间替换。

### 自动检查

```bash
npm run lint
npm run typecheck
npm test
npm run test:prediction-ui
NEXT_PUBLIC_SITE_URL=https://example.com ALLOW_MISSING_AUDIO_FILES=true npm run build
```
