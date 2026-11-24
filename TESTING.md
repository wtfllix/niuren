# 本地开发与测试指南

本文记录本项目完整的本地开发环境搭建、日常启动和验证流程。已经完成首次搭建时，直接执行“日常启动”即可，不需要重新安装依赖或执行数据库迁移。

## Agent 测试入口速查（V1）

先按 `AGENTS.md` 选择 L1/L2/L3，再查本节。以下按当前脚本核实；`npm test` 是 Vitest，不是 Playwright Test Runner，禁止传入 `--runInBand`。所有命令默认从仓库根目录执行，只有注明的社区依赖安装在生成目录执行。

“UI 使用模拟 API”不等于服务进程绝不访问数据库：主站全局组件仍可能发出其他请求；只连接明确的开发/测试环境。不要将有副作用的脚本指向生产。

### 命令、参数与服务

| 入口 | npm 命令 / 必需参数 | 环境变量名称 | 默认 URL / 端口 | 服务前置条件 |
| --- | --- | --- | --- | --- |
| 账号 UI | `npm run test:account-ui`；无必需 CLI 参数 | 可选 `ACCOUNT_UI_URL` | `http://localhost:3000`，页面 `/account` | 先启动已有 Next 开发服务；脚本不启动服务 |
| 语音单元测试 | `npm run test:voice`；无必需 CLI 参数 | 测试自行设置 fixture 环境，不要求真实 KOOK 凭据 | 无浏览器 URL | 不需要 Web 服务；以测试文件为准 |
| 语音真实 UI | `npm run test:voice-ui`；无必需 CLI 参数 | 可选 `VOICE_UI_URL`、`VOICE_QA_FONT`、`VOICE_UI_FIXED_CODE`、`VOICE_UI_RESERVED_CODE`；服务配置见下文 | `http://127.0.0.1:4185`，页面 `/kook`、`/manage/voice` | 先 `npm run voice:db:test`，再在另一终端 `npm run voice:dev:test`；需要测试 KOOK 配置和本地管理权限 |
| 伴侣主题 UI（Preflight 试点） | `npm run test:companion-theme-ui`；无必需 CLI 参数 | 可选 `COMPANION_UI_URL` | `http://127.0.0.1:4193`，页面 `/companion?preview=1` | 需要已启动的 Next **开发**服务；生产模式不启用此预览 |
| 伴侣商城 UI | `npm run test:companion-store-ui`；无必需 CLI 参数 | 可选 `COMPANION_UI_URL` | `http://127.0.0.1:4194`，页面 `/companion`、`/manage/companions` | 先启动 Next 开发服务；脚本也检查开发预览 |
| 社区单元回归 | `npm run test:community-v1a` 或 `npm run test:community-v1b` | 无额外必填环境变量；两入口当前均执行 `vitest run tests/community-` | 无浏览器 URL | 不需要 Web 服务；其中备份测试会执行本机子进程 |
| 社区推荐单元 / 生成契约 | `npm run test:community-recommendation`；`npm run test:community-recommendation-contract` | 无额外配置 | 无 HTTP 服务 | 单元无需生成源码；契约需已准备并安装依赖的社区源码，无数据库 |
| 社区推荐定向 UI | `npm run test:community-recommendation-ui` | 无额外配置 | 自建本机 Vite，读取实际监听端口 | 需准备社区前端及依赖、Chromium；API 使用隔离 fixture，自行关闭服务；不访问生产 |
| 社区图片处理 / 生成契约 | `npm run test:community-images`；`npm run test:community-images-contract` | 无额外配置 | 无 HTTP 服务 | 单元使用真实 Sharp 与临时文件；契约需准备社区源码，不连接数据库 |
| 社区图片定向 UI | `npm run test:community-images-ui` | 无额外配置 | Chromium 拦截 `https://community.test`，从本地生产构建提供资源，无 HTTP 监听 | 需先构建社区前端、安装 Chromium；使用隔离账号/API fixture 和临时媒体目录，结束清理；不访问生产 |
| 社区发布 MySQL 集成 | `npm run test:community-publication-mysql -- <socket>`；socket 必填 | 不读取 `.env`；启动库可选 `COMMUNITY_MYSQL_RUNTIME_DIR`、`COMMUNITY_MYSQL_TEST_DIR` | 仅专用 `/tmp/niuren-community-v1a-*/mysql.sock`；HTTP 动态本机端口 | 先准备社区源码/后端依赖，再 `npm run community:test-db`；不需要预启 Web |
| 社区机器人 MySQL / UI | `npm run test:community-bots-mysql -- <socket>`；可选 `--ui` | 不读取 `.env`；库启动变量同上 | `/tmp/niuren-community-v1a-*/mysql.sock` 或脚本允许的 v1b 专用路径；HTTP 动态端口，Vite 自动选取可用端口 | 先准备生成源码、后端依赖；带 `--ui` 还需前端依赖和 Chromium；先启动专用 MySQL |
| 社区后台帖子预览定向 UI | `npm run test:community-admin-preview-ui`；无必需参数 | 无必填配置，模拟管理 API | 自建本机 Vite 动态端口 | 需准备社区前端依赖和 Chromium；验证真实前台详情组件的桌面/手机预览、轮播、B 站卡片、视频地址和无公开接口/写请求；无常规截图，自动清理 |
| 社区 B 站卡片 UI（Preflight 试点） | `npm run test:community-bilibili-ui`；无必需 CLI 参数 | 无必填环境变量，不使用真实社区登录配置 | 自建 `127.0.0.1` Vite 服务，读取实际端口；页面 `/post?id=7`、`/publish` | 先准备社区源码/前端依赖；脚本自行启动和关闭 Vite，无需预启 Web/数据库 |
| 合成游戏基础 UI | `npm run test:merge-calf-ui`；无必需 CLI 参数 | 可选 `MERGE_CALF_UI_URL` | `http://127.0.0.1:4189`，页面 `/games/merge-calf` | 先启动 Next 服务；脚本不启动服务 |
| 合成游戏成绩真实 UI | `npm run test:merge-calf-scores-ui`；可选 `-- --records-only` | 无外部必填变量；脚本显式注入 `DATABASE_URL`、`DATABASE_SSL`、`AUTH_ENABLED`、`AUTH_DEV_OTP`、`AUTH_RATE_LIMITS_ENABLED`、`BETTER_AUTH_SECRET`、`RATING_COOKIE_SECRET`、`BETTER_AUTH_URL`、`NEXT_PUBLIC_SITE_URL`、`ALLOW_MISSING_AUDIO_FILES`、`NEXT_TELEMETRY_DISABLED` | PostgreSQL 和 Next 均使用动态本机端口 | 脚本自建临时库、执行迁移并启动 Next `--webpack`；无需预启 Web |
| 时光机 UI | `npm run test:time-machine-ui`；无必需 CLI 参数 | 可选 `TIME_MACHINE_UI_URL` | `http://127.0.0.1:4178`，首页 | 先启动 Next 服务；需要当前时光机静态素材和 Chromium/WebGL 能力 |
| Preflight 定向回归 | `npm test -- tests/testing-preflight.test.mjs` | 无必填环境变量 | 测试自建动态端口 HTTP 服务 | 无需开发服务/数据库/浏览器；执行环境需允许本地监听 |

### 弹幕审计定向验证

- L1 使用 `npm test -- tests/danmu-audit.test.ts`，在进程内模拟监听器及审计环境，无需 HTTP、浏览器或数据库。
- L2 使用 `npm run test:danmu-audit-ui`，需要 Chromium 与 OpenSSL。入口启动本机动态端口的 HTTPS 模拟监听器和 Next 开发服务，注入独立密码与令牌 fixture。自动关闭进程，关键截图保存至 `artifacts/danmu-audit/`。与同工作树的 Next 服务、构建、类型生成错开运行。

### 邮件群发定向验证

`npm test -- tests/community-launch-mail.test.mjs tests/shanghai-group-mail.test.mjs` 使用隔离临时 PostgreSQL 和测试回执，验证收件人范围、去重、模板校验和发送状态，不连接生产、不发送真实邮件。无需 Web 服务或 Playwright；需要本地监听权限。操作说明见 `docs/COMMUNITY_LAUNCH_MAIL_PLAN.md`。

### 身份、数据与常见失败

| 入口 | 数据库隔离 | 测试身份 | 创建/删除数据与资源 | 常见失败原因 |
| --- | --- | --- | --- | --- |
| 账号 UI | 无测试数据库；账号/认证 API 使用脚本内模拟响应 | 模拟游客及已登录账号，无需真实登录 | 在模拟状态中测试账号修改、内容删除等；写入本机截图 | Next 未启动、URL 不符、页面编译/私有媒体校验失败、Chromium 权限 |
| 语音单元测试 | fixture/替身，以各文件为准 | 模拟身份 | 测试内存状态 | 配置或服务契约断言失败；不能用真实 KOOK 值代替 fixture |
| 语音真实 UI | 专用本地持久测试集群 `127.0.0.1:55433/postgres`，不是每次销毁的临时库 | 匿名管理 Cookie、真实本地 OTP 会话、本地管理权限 | **真实创建/关闭 KOOK Channel/Invite，领取/分配号码并写库；不保证还原所有账号/固定号记录** | `.env.voice.local` 不完整、功能/管理权限不符、KOOK 不可用、测试号码占用、端口/浏览器权限 |
| 伴侣主题 UI | 无数据库依赖，开发预览数据 | 内置模拟预览，不需要登录 | 浏览器 localStorage/多标签页状态及截图；不购买/发积分 | 指向生产模式或错误工作树、缺素材/字体、服务未就绪 |
| 伴侣商城 UI | 商店/账号/管理 API 使用模拟响应 | 模拟登录、游客和管理数据 | 模拟购买/装备/积分状态及截图，不是真实购买验证 | 开发预览不可用、前端与模拟接口契约不符、服务/浏览器未就绪 |
| 社区单元回归 | fixture 和本地临时文件 | 模拟身份 | 部分测试创建/清理临时目录并调用备份命令替身 | 子进程权限、fixture/生成契约变更 |
| 社区发布/机器人 MySQL | 指定本地 socket 中创建随机测试库，结束删除；测试媒体目录也清理 | 临时账号/签名会话，主站及机审替身 | 创建/删除**随机测试库**与测试媒体；带 UI 时关闭浏览器/Vite | socket 不存在、MySQL 非 8、生成源码/依赖不全、迁移账本冲突、监听权限 |
| 社区 B 站卡片 UI | 无数据库；页面 API 使用模拟响应 | 脚本注入浏览器本地身份和模拟 `/api/auth/me` | 内存草稿/投稿状态、截图；关闭自建 Vite/浏览器 | 未执行 prepare、缺 Vite 依赖、登录 fixture 不生效、卡片/编辑器断言失败 |
| 合成游戏基础 UI | 不自建数据库；不会自动登录 | 新浏览器游客 | 本机游戏/存储/截图；允许成绩接口请求，断言游戏操作没有其他新增非 GET/HEAD 请求；不代表真实成绩落库验证 | Next 未启动、介绍弹窗/素材不符、布局或运行时错误 |
| 合成游戏成绩 UI | 自建临时 PostgreSQL，结束停库 | 真实本地固定 OTP 登录，不发真实邮件 | 临时库中的账号、成绩、回执等读写和清理；保留 `/tmp/niuren-calf-scores-ui-*` 诊断目录 | PostgreSQL/浏览器权限、迁移失败、`.next` 竞争、真实成绩链路断言失败 |
| 时光机 UI | 不自建数据库 | 无需登录 | 页面交互/截图；拦截向 B 站导航，不测试真实视频播放 | WebGL/素材缺失、页面/动画状态不符、服务/浏览器权限 |

### 启动与配置约定

- 已有 Next 服务仅在工作树、页面模式和测试所需配置匹配时复用。指定 URL 的例子：`COMPANION_UI_URL=http://127.0.0.1:3000 npm run test:companion-theme-ui`。不同入口不强制同端口。
- 需要新建开发服务时，使用项目入口，例如 `npm run dev -- --hostname 127.0.0.1 --port 4193`；启动前检查该端口。仅缺本地私有音频且本次不验证音频交付时，可使用既有 `ALLOW_MISSING_AUDIO_FILES=true` 开发选项，不能将其作为媒体发布验证。
- Next 服务按框架规则加载环境，开发时优先级为既有 `process.env`、`.env.development.local`、`.env.local`、`.env.development`、`.env`。独立 Node UI 脚本不会自动继承另一终端服务加载的 `.env`；URL 等变量按入口明确传入。修改服务配置后需确认进程重新加载。
- 语音入口读取忽略文件 `.env.voice.local`。`voice:dev:test` 已通过 `process.loadEnvFile()` 加载后再启动 Next，勿恢复成 `node --env-file=... next ...` 的旧方式。`voice:db:test` 强制检查上述专用集群地址；`VOICE_TEST_PORT` 可覆盖 Web 端口，但 UI 端须相应设置 `VOICE_UI_URL`。
- 语音真实链路需要 `KOOK_BOT_TOKEN`、`KOOK_GUILD_ID`、`KOOK_VOICE_CATEGORY_ID`、`DATABASE_URL`、`DATABASE_SSL`、`RATING_COOKIE_SECRET`、认证与本地管理配置；`VOICE_ENABLED` 须启用。固定 OTP 测试依赖开发环境的 `AUTH_DEV_OTP`；全部配置含义见 [语音 V1](docs/voice/V1.md)。不要打印或用虚构配置启动真实链路。
- 社区源码用 `npm run community:prepare` 生成。在需要的 `.local/community/source/express-project` 或 `vue3-project` 中执行 `npm ci --no-audit --no-fund` 安装锁定依赖。`npm run community:test-db` 输出专用 socket；将它作为 MySQL 测试的位置参数传入，不改成 TCP/生产连接串。
- 社区 B 站脚本保留 Vite `port: 0` 配置并读取实际监听端口；当前 Vite 会将这个配置按默认 5173 起选取可用端口，并非操作系统随机端口。不要猜测实际地址，也不要为此改变其他测试的端口机制。
- 隔离成绩 UI 继续自建数据库与服务；不要同时在同一工作树运行 build/typecheck，避免争用 `.next`。`--records-only` 只定向验证记录管理，不代表完整成绩链路通过。

### 公共 Preflight 与故障入口

实现为 `scripts/testing/preflight.mjs`，已接入伴侣主题、社区 B 站卡片及两个品牌测试入口。它不读取或修改 `.env`，不自动登录、不启动服务、不杀进程，不添加浏览器安全绕过参数。

- 配置/参数检查只报告名称和缺失状态，不输出值。生成源码/依赖缺失时给出准备步骤。
- HTTP GET 同时检查目标地址、状态、响应类型与入口提供的服务契约。伴侣主题要求开发预览标识；不会用全站 `/health` 的数据库状态误判无数据库依赖的预览。
- 只接受本机、无凭据的 origin。重定向默认拒绝；正常匿名登录检查须显式声明 `allowRedirects` / `allowLogin` 和预期响应。已有浏览器登录状态在浏览器上下文内检查，不能用无 Cookie 的 HTTP 探针代替。
- 已有服务默认单次探测；只有自建服务可显式给出有限的就绪窗口。错误页、身份错误、服务契约不符不盲目重试。
- 常见分类为 `PERMISSION`、`PORT_IN_USE`、`CONNECTION_REFUSED`、`CONNECTION_RESET`、`NOT_READY`、`IDENTITY`、`ENV_MISSING`、`ARGUMENT`、`DEPENDENCY`、`RESPONSE_TYPE`、`SERVICE_MISMATCH`。按 [已知故障索引](docs/testing/KNOWN_ISSUES.md) 排查；不要扩大等待来掩盖原因。



## Brand V1 测试预算与 QUICK（V1.1）

品牌页面与测试入口已合入 main，可在当前仓库根目录运行。先读 [效率治理说明](docs/testing/EFFICIENCY_V1_1.md) 与 [故障索引](docs/testing/KNOWN_ISSUES.md)。迭代默认 L1/QUICK，冻结后定向，最终每套完整矩阵原则上一轮。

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
