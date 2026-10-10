# 三千牛棚

围绕虎牙主播 KarsaJ（牛人）整理的女性嘉宾人物档案与 Bilibili 视频导览站。

核心路径是：**行程时间轴 → 事件记录弹窗 → Bilibili 原视频**，嘉宾档案作为独立内容继续保留。

当前版本：`v1.1.0`（新增“想对牛人说”便利贴墙）

直播间自动打卡与热门弹幕助手的安装、账号绑定和常见问题，见[面向用户的使用指南](docs/LIVE_CHECKIN_USER_GUIDE.md)。

## 功能

- S 形行程时间轴，事件节点展示日期、合照并在本页打开行程弹窗
- 嘉宾简介、标签、社交链接与经典视频列表
- 嘉宾目录与姓名、别名、标签搜索
- 浏览器本地“夯拉榜”及带站点访客数的高清分享图
- 人物互动默契与行程节点的五星评分
- 首页匿名独立访客累计人数
- “想对牛人说”匿名便利贴墙
- 直播弹幕墙与随机音乐播放器
- 基础 SEO、Open Graph、sitemap 和 robots 配置
- 手机与桌面自适应
- 仅限本机开发环境的简易内容管理页

实验性小游戏代码目前保留在仓库中，但没有公开入口，也不会被搜索引擎收录。

## 技术栈

- Next.js 16、React 19、TypeScript
- Tailwind CSS 4 与项目自定义 CSS
- JSON 内容库，无需内容数据库
- PostgreSQL 17，用于互动默契评分和匿名访客计数
- Docker Compose、Nginx、Cloudflare、GitHub Container Registry
- Vitest、ESLint、GitHub Actions 自动构建镜像

生产结构：

```text
GitHub Actions → GHCR Web 镜像
                    ↓
访客
  ↓
Cloudflare（DNS / HTTPS / CDN / WAF）
  ↓
Nginx（反向代理 / 限流 / 静态缓存）
  ↓
Next.js standalone 容器
  ├─ PostgreSQL（评分与匿名访客数据）
  └─ VPS 只读音乐目录
```

## 主要页面

| 地址 | 用途 |
| --- | --- |
| `/` | 首页与行程时间轴 |
| `/people` | 全部嘉宾与搜索 |
| `/ranking` | 浏览器本地夯拉榜 |
| `/stats` | 行程节点五星评分榜与分布统计 |
| `/danmu` | 最新直播弹幕：1/5/10 分钟 Top 10、今日 Top 50 与最新一场热度轨迹 |
| `/say` | “想对牛人说”匿名便利贴墙 |
| `/privacy` | 匿名 Cookie、评分、访客统计与访问分析说明 |
| `/manage` | 本地人物维护，仅开发环境开放 |
| `/manage/events` | 本地行程节点维护，仅开发环境开放 |
| `/manage/videos` | 本地全局视频资料库维护，仅开发环境开放 |
| `/manage/music` | 本地音乐维护，仅开发环境开放 |
| `/manage/comments` | 受 Cloudflare Access 保护的统一留言审核后台，待审核内容支持单条或批量处理 |
| `/health` | 容器与反向代理健康检查 |

生产环境中的 `/manage`、`/manage/events`、`/manage/videos`、`/manage/music` 及其写入接口会返回 404，不能作为线上后台使用。

## 便利贴接口

“想对牛人说”页面使用同源 JSON 接口：

- `GET /api/v1/notes`：每次读取 20 张便利贴；`sort=recent` 按时间从新到旧排列（默认），`sort=liked` 按点赞数、时间和 ID 依次降序排列。响应中的 `nextCursor` 可作为同一排序方式下一次请求的 `cursor` 参数，页面会自动向下加载。
- `POST /api/v1/notes`：提交 `{"nickname":"可重复昵称","content":"想说的话"}`，昵称为 1–16 个字符且无需唯一，内容为 2–300 个字符；提交后进入统一留言后台，审核通过才会公开展示。
- `PUT /api/v1/notes/:id/like`：点赞或取消点赞，请求体为 `{"liked":true|false}`；接口会返回该便利贴的最新点赞数和当前设备是否已点赞。

提交和点赞接口要求 `Content-Type: application/json` 和有效的同源 `Origin`，并按匿名设备和 IP 限流。便利贴不支持网址，每个匿名设备 24 小时最多提交 3 张；同一匿名设备对同一张便利贴只能记一次点赞，点击爱心可取消。

`004-niuren-notes.sql` 会在便利贴表为空时写入 10 条初始内容，其中 5 条直接展示、5 条进入待审核，便于验证完整审核流程。已有任何便利贴时不会重复写入；迁移也会将尚未人工处理的对应初始内容转入待审核，审核完成后重复执行不会重置结果。

## 本地运行

建议使用 Node.js 24，最低要求为 Node.js 22。

```bash
npm ci
cp .env.example .env.local
npm run dev
```

打开 <http://localhost:3000>。如果暂时不测试评分或访客计数，可以把 `.env.local` 中的 `RATINGS_ENABLED` 或 `VISITOR_COUNTER_ENABLED` 改为 `false`。

### 本地测试互动默契评分和访客计数

没有 Docker 时，可使用项目已安装的 PostgreSQL 17 测试二进制。在两个终端分别运行：

```bash
npm run db:local
npm run dev
```

`db:local` 首次启动时会创建被 Git 忽略的 `.env.local` 和 `.local/postgres/`，依次执行 `deploy/postgres/` 中的迁移；以后启动会保留数据并只执行新增迁移。数据库只监听 `127.0.0.1:55432`，停止数据库终端不会删除数据。

需要预览完整淘汰赛图时，可运行 `npm run db:demo-playoffs`：脚本只连接上述本地数据库，每组随机抽两支晋级队伍，打乱后填入八个首轮席位，并设置本地预测窗口。已有晋级结果或首轮席位时会拒绝覆盖。

如已安装 Docker Engine 与 Docker Compose 插件，也可以让 `.env` 和 `.env.local` 使用同一组数据库密码：

```bash
cp .env.example .env
cp .env.example .env.local
docker compose up -d db
npm run dev
```

数据库只绑定到 `127.0.0.1:5432`。首次创建数据卷时会自动依次执行 `deploy/postgres/` 下的表结构脚本。如果数据库卷已经存在，需要按照 [部署指南的数据库迁移章节](DEPLOYMENT.md#14-数据库迁移)手动执行新增迁移。如果本机的 5432 已被占用，可在 `.env` 中设置 `POSTGRES_PORT=5433`，并同步修改 `.env.local` 的 `DATABASE_URL`。

停止本地数据库：

```bash
docker compose stop db
```

## 内容维护

推荐在本地开发服务中维护内容：

- <http://localhost:3000/manage>：人物、合照、简介、社交账号和 Bilibili 视频
- <http://localhost:3000/manage/events>：行程节点、日期范围、地点、同行人物、合照和关联视频
- <http://localhost:3000/manage/videos>：全局 Bilibili 视频解析、编辑和删除
- <http://localhost:3000/manage/music>：歌曲批量上传、逐首自动转码、歌名和歌手

保存后的文件位置：

- 人物资料：[content/people.json](content/people.json)
- 夯拉榜候选项：[content/ranking-items.json](content/ranking-items.json)
- 行程节点：[content/timeline-events.json](content/timeline-events.json)
- 视频资料库：[content/videos.json](content/videos.json)
- 页面文案：[content/site-copy.json](content/site-copy.json)
- 弹幕内容：[content/danmaku.json](content/danmaku.json)
- 播放列表：[content/music.json](content/music.json)
- 人物图片：`public/images/people/<slug>/`
- 夯拉榜图片：`public/images/ranking/`
- 行程图片：`public/images/events/<event-id>/`
- 全局视频封面：`public/images/videos/<video-id>/`
- 网页音乐：`public/audio/`（二进制音频不进入 Git）

保存只会修改本地文件。正式网站需要将内容和图片提交到 Git 并推送到 GitHub，由 Actions 自动构建 GHCR Web 镜像；VPS 随后拉取新镜像。音乐配置会提交，实际音频文件需要单独同步到 VPS，并以只读目录挂载进容器。

夯拉榜使用独立的多榜单数据，不再自动引用人物档案。推荐通过 <http://localhost:3000/manage/ranking> 维护，也可以把图片放进 `public/images/ranking/` 后按以下格式编辑 `content/ranking-items.json`；`description` 和 `image` 可以省略：

```json
{
  "boards": [
    {
      "id": "example-board",
      "title": "示例榜单",
      "description": "这是榜单切换时显示的说明。",
      "items": [
        {
          "id": "candidate-001",
          "name": "候选名称",
          "image": "/images/ranking/example-board/candidate-001.webp"
        }
      ]
    }
  ]
}
```

榜单和候选项 `id` 发布后应保持不变；修改榜单 ID 会使该榜单在访客浏览器里的旧排名失效。

内容维护约定：

1. 人物、行程和视频 `id` 发布后不要修改或复用；BVID 在视频库中保持唯一。
2. `slug` 只使用小写英文、数字和连字符。
3. 视频地址必须是 Bilibili HTTPS 链接。
4. 行程节点合照建议使用 4:3，优先采用压缩后的 WebP、AVIF 或 JPG。
5. 页面通用文案的字段说明见 [content/COPY_GUIDE.md](content/COPY_GUIDE.md)。

## 环境变量

完整模板见 [.env.example](.env.example)。

| 变量 | 必填 | 说明 |
| --- | --- | --- |
| `NEXT_PUBLIC_SITE_URL` | 生产必填 | 正式站点完整 URL，用于 canonical、sitemap 和分享信息 |
| `NEXT_PUBLIC_CF_BEACON_TOKEN` | 否 | Cloudflare Web Analytics Token；留空则不加载 |
| `NEXT_PUBLIC_CORRECTION_URL` | 否 | 纠错或删除申请地址；留空则隐藏入口 |
| `WEB_IMAGE` | 否 | Web 镜像地址，默认 `ghcr.io/wtfllix/niuren` |
| `IMAGE_TAG` | 否 | Web 镜像标签，默认 `latest`；回滚时可使用 `sha-*` 标签 |
| `WEB_PORT` | 否 | Web 在宿主机回环地址监听的端口，默认 `3000`；端口占用时可改为 `3100` |
| `RATINGS_ENABLED` | 否 | 是否启用人物互动默契与行程节点五星评分，默认 `true` |
| `VISITOR_COUNTER_ENABLED` | 否 | 是否启用首页匿名独立访客计数，默认 `true` |
| `COMMENTS_ENABLED` | 否 | 是否启用审核后展示的嘉宾与行程留言，默认 `false` |
| `NIUREN_NOTES_ENABLED` | 否 | 是否启用“想对牛人说”便利贴墙；需完成数据库迁移和留言审核 Access 配置 |
| `POSTGRES_PASSWORD` | Docker 必填 | PostgreSQL 用户密码 |
| `POSTGRES_PORT` | 否 | PostgreSQL 本机回环端口，默认 `5432` |
| `DATABASE_URL` | 本地开发必填 | 本地 Next.js 连接 PostgreSQL 的地址 |
| `DATABASE_SSL` | 否 | 外部托管数据库要求 TLS 时设为 `true` |
| `RATING_COOKIE_SECRET` | 生产必填 | 至少 32 字符，用于签名匿名评分、留言、便利贴及访客设备 Cookie |
| `CF_ACCESS_TEAM_DOMAIN` | 启用任一公开留言时必填 | Cloudflare Access 团队域名，例如 `team.cloudflareaccess.com` |
| `CF_ACCESS_AUD` | 启用任一公开留言时必填 | 统一留言审核 Access 应用的 Audience 标签 |
| `COMMENT_ADMIN_EMAILS` | 启用任一公开留言时必填 | 可审核留言和便利贴的邮箱，多个邮箱用英文逗号分隔 |
| `DANMU_API_BASE_URL` | 启用弹幕数据时必填 | 监听器 HTTPS API 基址，仅供 Next.js 服务端访问 |
| `DANMU_API_TOKEN` | 启用弹幕数据时必填 | 监听器独立只读令牌，不得使用管理员令牌或 `NEXT_PUBLIC_` 前缀 |
| `ADMIN_API_TOKEN` | 主播工作台 SSE 可选 | 监听器实时事件流备用令牌，仅供 Next.js 服务端 Authorization Header 使用；不得进入 URL、SSE data、日志或 `NEXT_PUBLIC_` 变量。未配置 `DANMU_API_TOKEN` 时才使用 |
| `DANMU_EXTERNAL_ROOM_ID` | 启用弹幕数据时必填 | 当前环境读取的虎牙公开房间号 |
| `DANMU_STUDIO_PASSWORD` | 启用主播工作台时必填 | 主播工作台共享密码，仅供服务端校验；不得使用 `NEXT_PUBLIC_` 前缀或写入 URL |
| `DANMU_STUDIO_SESSION_SECRET` | 启用主播工作台时建议独立配置 | 至少 32 字符，用于签名 Studio 的 HttpOnly 会话 Cookie；未配置时依次复用 `BETTER_AUTH_SECRET`、`RATING_COOKIE_SECRET` |
| `DANMU_TEST_MODE` | 否 | 替身直播间联调时设为 `true`，页面会显示测试数据提示 |

`NEXT_PUBLIC_*` 会进入浏览器构建产物，不能存放密码、API Token 或私钥。`.env` 与 `.env.local` 已被 Git 忽略，不要强制提交。

主播工作台使用 `/danmu/studio/login` 的站内密码页和 HttpOnly Cookie。Cloudflare Access 可以继续保护 `/manage/*`，但不能覆盖 `/danmu/studio*` 与 `/api/v1/danmu/studio/*`，否则请求不会到达站内登录逻辑。

推荐生成密钥：

```bash
openssl rand -hex 32
openssl rand -hex 48
```

## 发布前验收

数据库连接、上海冠军赛预测流程和边界测试步骤见 [测试指南](TESTING.md)。

```bash
npm run verify:content
npm run lint
npm run typecheck
npm test
NEXT_PUBLIC_SITE_URL=https://niu123.net npm run build
```

构建会校验人物数据、重复 ID、日期、Bilibili 域名，以及图片和音乐是否缺失或未被引用。GitHub Actions 会在推送到 `main` 或创建 Pull Request 时执行同一套检查；`main` 校验成功后还会构建 `linux/amd64` 镜像并推送到 GHCR。

## 部署

完整流程见 [DEPLOYMENT.md](DEPLOYMENT.md)，包含：

- 首次同步 GitHub
- Ubuntu VPS、Docker、Nginx 与 Cloudflare 配置
- PostgreSQL 初始化和备份
- 更新、回滚、日志排查与发布检查表

最简容器启动命令：

```bash
cp .env.example .env
docker compose pull web
docker compose up -d
curl --fail http://127.0.0.1:3000/health
```

请先填写正式环境变量，不要把示例密码直接用于生产。

## 数据与版权说明

- 本项目是非官方资料整理站，视频和相关素材版权归原作者及平台所有。
- 发布人物照片、简介、社交链接和音乐前，请确认来源、授权范围和删除机制。
- `public/images/` 内的图片会随公开 GitHub 仓库一起公开下载；无法确认再分发权时，建议使用私有仓库或在发布前移除相关素材。
- `public/audio/` 已被 Git 和 Docker 构建上下文忽略，音乐文件需要通过 SSH/SFTP 单独同步到 VPS，再由 Compose 只读挂载，不能依赖镜像或 `git pull`。
- 仓库目前未附加开源许可证。公开可见不等于允许他人复制、修改或再分发代码；需要开放授权时请另行选择并添加 `LICENSE`。

项目范围与后续规划见 [implement.md](implement.md)。

牛棚语音 V1 的运行配置、权限方案及发布前验收见 [docs/voice/V1.md](docs/voice/V1.md)，本轮交付记录见 [docs/voice/DELIVERY.md](docs/voice/DELIVERY.md)。功能默认关闭，正式环境需完成普通账号、PC 与移动端验收后才能启用。
