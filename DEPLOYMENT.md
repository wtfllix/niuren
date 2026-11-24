# 三千牛棚 V1.1 部署指南

本文档面向 Ubuntu VPS，目标架构为：

```text
GitHub → Actions 构建 → GHCR Web 镜像
   └────→ VPS Git 工作区（Compose、迁移和 Nginx 配置）
                         ↓
                    Docker Compose
                     ├─ 拉取 Next.js Web 镜像
                     └─ PostgreSQL
Cloudflare → Nginx → 127.0.0.1:3000
```

示例正式域名使用 `niu123.net`，代码目录使用 `/opt/niuren`。如果你的实际值不同，请统一替换。

## 0. 日常快速发布

首次在发布电脑上创建本机目标文件（该文件已被 Git 忽略，避免公开 Cloudflare 源站地址）：

```bash
printf '%s\n%s\n' 'root@YOUR_VPS_IP' 'YOUR_VPS_SSH_PORT' > .deploy-target
chmod 600 .deploy-target
```

`.deploy-target` 第一行是 `user@host`，第二行是 SSH 端口；第二行留空时默认使用 `22`。

日常发布只执行以下流程：

```bash
# 1. 确认并提交本次版本；public/audio 会被忽略，这是正常现象
git status --short
git add -A
git diff --cached --check
git commit -m "feat: describe this release"

# 2. 一条命令完成检查、推送、镜像发布、音乐同步和 VPS 更新
./scripts/deploy-remote.sh
```

脚本固定执行：

1. 检查工作区必须位于 `main` 且没有未提交修改。
2. 运行内容校验、Lint、类型检查、测试和正式域名生产构建；随后自动增量上传 JSON 引用的音视频到 OSS，并核对两条加速线路的内容、类型、体积与 Range。缺上传凭据、漏传或内容冲突都会在推送前终止。首次按 `docs/MEDIA_MAINTENANCE.md` 配置本机 `.env.media.local`，之后仍使用同一条发布命令。
3. 推送 `main` 后，从本机 SSH 到 VPS，循环拉取对应提交的 `sha-xxxxxxx` 镜像；精确 SHA 镜像可拉取即表示 GitHub Actions 的 `verify` 与 `publish-image` 已成功完成，不依赖 GitHub API。
4. 用 `rsync` 同步 Compose、部署模板、数据库迁移文件和活动贴纸补发 SQL，并增量同步 `public/audio/`；不会删除 VPS 上的旧音频，也不要求 VPS 执行 `git pull`。
5. 若缺少任一增量结构或数据（包括赛事预测 `014` 至 `019`、`025`、`027` 至 `030`、位置资料 `031`、陪伴与积分 `035` 至 `039`、管理员角色 `041`，以及合成大牛崽排行榜 `042`、`043`），先生成可校验的数据库备份再执行迁移。`030` 仅一次将上海淘汰赛预测截止延至北京时间 2026 年 10 月 8 日 23:59；保留用户预测和计分，已有首轮以外的淘汰赛赛果时拒绝调整。合成大牛崽 `043` 会把 `042` 的单账号主键升级为账号、规则组和规则版本的复合主键，并保留已有最佳成绩；迁移按完整字段、主键、约束和索引校验。
6. 切换 Web 前自动预览历史活动贴纸资格；有待补发记录时，先备份并验证数据库备份，再幂等补发，仅处理同一活动已有评分和审核通过留言的未封禁账号。失败会终止发布，重复发布不会重复发放。
7. 切换 Web 前安装精确的成绩提交与榜单读取 Nginx 路由，并为合成大牛崽的静态音乐和音效启用独立缓存策略；安装器保留现有域名、证书和其他规则，执行 `nginx -t` 后 reload，失败时恢复旧配置。
8. 从当前与待发布镜像合并 Next.js 静态资源，把 `.env` 的 `IMAGE_TAG` 固定为本次 `sha-xxxxxxx` 并重建 Web 容器；严格校验运行中的容器确实使用本次精确 SHA 镜像，再检查 VPS 和公网 `/health` 以及排行榜读取、成绩匿名提交鉴权探针，切换失败会自动恢复上一镜像标签。

可选环境变量：

| 变量 | 默认值 | 用途 |
| --- | --- | --- |
| `NIUREN_DEPLOY_TARGET` | 读取 `.deploy-target` | 临时覆盖 SSH 目标 |
| `NIUREN_SSH_PORT` | 读取 `.deploy-target` 第二行，默认 `22` | 临时覆盖 VPS SSH 端口 |
| `NIUREN_REMOTE_DIR` | `/opt/niuren` | VPS 项目目录 |
| `NIUREN_SITE_URL` | `https://niu123.net` | 构建及公网健康检查地址 |
| `NIUREN_SSH_KEY` | `~/.ssh/id_ed25519` | 发布使用的 SSH 私钥 |
| `NIUREN_GITHUB_REPO` | `wtfllix/niuren` | 发布结果中显示的 Actions 仓库 |
| `NIUREN_WEB_IMAGE` | `ghcr.io/wtfllix/niuren` | VPS 等待并拉取的 Web 镜像 |

脚本需要本机安装 `curl`、`rsync`、`ssh`、Node.js/npm。它不会自动提交修改，也不会清理旧镜像。迁移前的数据库备份保存在 VPS 项目的 `backups/`，不会自动删除。VPS 磁盘超过 90% 时，保留当前版本和上一个回滚版本，参考第 12 节清理更早镜像。

## 1. 上线前准备

需要提前准备：

- 一台 Ubuntu 22.04 或 24.04 VPS
- 已接入 Cloudflare 的域名
- 一个 GitHub 仓库，含媒体素材时建议设为 Private
- 可以使用 `sudo` 的非 root 用户
- VPS 上开放的 SSH 管理入口

官方参考：

- [Docker Engine 安装](https://docs.docker.com/engine/install/ubuntu/)
- [将本地代码添加到 GitHub](https://docs.github.com/en/migrations/import-source-code/using-the-command-line-to-import-source-code/adding-locally-hosted-code-to-github)
- [Cloudflare Origin CA](https://developers.cloudflare.com/ssl/origin-configuration/origin-ca/)
- [Cloudflare Full (strict)](https://developers.cloudflare.com/ssl/origin-configuration/ssl-modes/full-strict/)
- [Cloudflare 官方 IP 段](https://www.cloudflare.com/ips/)

### 1.1 素材与仓库可见性

`public/images/` 中的图片会进入 Git 历史。公开 GitHub 仓库意味着任何人都可以下载这些图片。无法确认照片或其他素材的再分发权时，应使用私有仓库或先移除相关素材。

`public/audio/` 中的音频已被 Git 和 Docker 构建上下文忽略，不会上传 GitHub 或进入 GHCR 镜像。它们单独保存在 VPS，并以只读目录挂载给 Web 容器。上线前仍需确认网站播放这些音乐所需的授权。

人物与音乐管理页仅供本机开发使用。线上运营管理页统一验证站内登录和管理员角色，详见 docs/ADMIN_ACCESS.md。不要为了在线编辑而把 `NODE_ENV` 改成 `development` 部署到公网。

## 2. 首次同步到 GitHub

先在本地完成发行检查：

```bash
npm ci
npm run verify:content
npm run lint
npm run typecheck
npm test
NEXT_PUBLIC_SITE_URL=https://niu123.net npm run build
```

这里必须使用准备上线的真实 HTTPS 域名。生产构建会拒绝空值、localhost 和 HTTP 地址。

确认没有秘密文件被 Git 跟踪：

```bash
git ls-files '.env' '.env.local' '*.pem' '*-key.pem'
```

上面的命令应没有输出。`.env.example` 是不含真实密钥的公开模板，可以正常提交。

提交前检查变更范围和空白错误：

```bash
git status --short
git diff --check
git diff --stat
```

确认所有新增图片、删除的旧占位文件和代码修改都属于本次发行，再统一暂存并复查：

```bash
git add -A
git diff --cached --check
git diff --cached --stat
git status --short
```

如果当前目录还不是 Git 仓库：

```bash
git init
git add .
git commit -m "release: v1.1.0"
git branch -M main
git remote add origin git@github.com:YOUR_NAME/YOUR_REPOSITORY.git
git push -u origin main
```

如果已有 Git 仓库，只需提交当前封板内容：

```bash
git add .
git commit -m "release: v1.1.0"
git push origin main
```

建议为封板版本添加不可变标签：

```bash
git tag -a v1.1.0 -m "三千牛棚 v1.1.0 便利贴与统一留言审核"
git push origin v1.1.0
```

推送后等待 GitHub Actions 中的 `CI` 工作流全部通过。`verify` 成功后，`publish-image` 会自动构建 `linux/amd64` 镜像并发布：

- `ghcr.io/wtfllix/niuren:latest`：当前 `main`
- `ghcr.io/wtfllix/niuren:sha-<提交短哈希>`：用于精确发布和回滚

首次发布后，在 GitHub 仓库或个人主页的 Packages 中确认 `niuren` 容器包已经出现。容器包可以设为公开以匿名拉取；如果保持私有，VPS 必须登录 GHCR。

## 3. 准备 VPS

### 3.1 基础软件

```bash
sudo apt update
sudo apt install -y ca-certificates curl git nginx openssl rsync ufw
```

按照 [Docker 官方 Ubuntu 安装文档](https://docs.docker.com/engine/install/ubuntu/) 安装 Docker Engine、Buildx 与 Compose 插件。安装后确认：

```bash
docker --version
docker compose version
sudo systemctl enable --now docker
sudo systemctl enable --now nginx
```

如果当前用户没有 Docker 权限，可以在本文命令前加 `sudo`。不要为了省事让 Docker API 监听公网端口。

### 3.2 基础防火墙

先放行 SSH，确认规则无误后再启用防火墙：

```bash
sudo ufw allow OpenSSH
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw enable
sudo ufw status verbose
```

上线稳定后，建议在 VPS 服务商防火墙或 UFW 中将 80/443 的来源进一步限制为 [Cloudflare 官方 IPv4/IPv6 段](https://www.cloudflare.com/ips/)，避免攻击者绕过 Cloudflare 直连源站。

操作防火墙时保留当前 SSH 会话，并用第二个终端验证新连接成功后再退出，避免把自己锁在服务器外。

## 4. 拉取发行代码

```bash
sudo mkdir -p /opt/niuren
sudo chown "$USER":"$USER" /opt/niuren
git clone git@github.com:wtfllix/niuren.git /opt/niuren
cd /opt/niuren
git checkout main
git pull --ff-only origin main
```

私有仓库推荐使用只读 Deploy Key；不要把个人 GitHub 密码或长期 Token 写进脚本。

## 5. 配置生产环境变量

```bash
cd /opt/niuren
cp .env.example .env
chmod 600 .env
openssl rand -hex 32
openssl rand -hex 48
openssl rand -hex 48
```

将第一条随机结果用作数据库密码，第二条用作匿名设备 Cookie 密钥，然后编辑 `.env`：

```dotenv
NEXT_PUBLIC_SITE_URL=https://niu123.net
NEXT_PUBLIC_CF_BEACON_TOKEN=
NEXT_PUBLIC_CORRECTION_URL=
DANMU_API_BASE_URL=https://api.niu123.net
DANMU_API_TOKEN=这里填写网站专用的只读弹幕令牌
DANMU_EXTERNAL_ROOM_ID=这里填写当前监听的虎牙房间号
DANMU_STUDIO_PASSWORD=这里填写主播工作台共享密码
DANMU_STUDIO_SESSION_SECRET=这里填写第三条随机结果
DANMU_TEST_MODE=false
DANMU_HOT_RANKING_ENABLED=true
WEB_IMAGE=ghcr.io/wtfllix/niuren
IMAGE_TAG=latest
WEB_PORT=3000

RATINGS_ENABLED=true
VISITOR_COUNTER_ENABLED=true
COMMENTS_ENABLED=false
NIUREN_NOTES_ENABLED=false
POSTGRES_PASSWORD=这里填写第一条随机结果
POSTGRES_PORT=5432
DATABASE_URL=postgresql://niuren:这里填写同一个数据库密码@127.0.0.1:5432/niuren
DATABASE_SSL=false
RATING_COOKIE_SECRET=这里填写第二条随机结果

```

注意：

- 推荐使用十六进制随机密码，避免 `DATABASE_URL` 出现未编码的特殊字符。
- `DANMU_EXTERNAL_ROOM_ID` 使用虎牙公开房间号（例如 `998`），不是监听器数据库内部 UUID。切换监听房间后需同步修改 VPS `.env` 并重建 Web 容器；`DANMU_API_TOKEN` 只放在 VPS，禁止提交到仓库。
- `DANMU_STUDIO_PASSWORD` 只由 Studio 登录接口在服务端校验；`DANMU_STUDIO_SESSION_SECRET` 至少 32 字符。两者都禁止使用 `NEXT_PUBLIC_` 前缀、写入 URL 或打印到日志。
- `DANMU_HOT_RANKING_ENABLED=true` 会按直播场次保存 Top 50 快照并开放匿名点赞、收藏；启用前必须应用 `009-danmu-hot-ranking.sql` 和 `010-danmu-hot-session-counts.sql`，管理端使用站内登录和管理员角色验证。
- Compose 中的 Web 容器会自动使用内部主机名 `db`，无需手动修改。
- `NEXT_PUBLIC_*` 在 GitHub 构建镜像时写入前端产物；VPS `.env` 中的同名值用于运行时，但不能改写已经生成的静态页面。
- 生产构建会拒绝缺失、localhost 或非 HTTPS 的 `NEXT_PUBLIC_SITE_URL`；容器健康检查会在数据库功能缺少数据库地址或 Cookie 密钥时返回 503。
- 当前 Actions 工作流将公开域名固定为 `https://niu123.net`。域名变更时必须同时修改工作流构建参数和 VPS `.env`；canonical、sitemap 和分享信息以构建镜像时的值为准。
- `WEB_PORT` 默认是 `3000`；如果宿主机已有其他服务占用该端口，可改为 `3100`，并同步修改 Nginx upstream 与本机健康检查地址。
- `IMAGE_TAG=latest` 适合日常更新；需要锁定或回滚时改为 Actions 生成的 `sha-*` 标签。
- 留言功能应先保持 `COMMENTS_ENABLED=false`；完成第 10 节的站内管理员配置和 `003-comments.sql` 迁移后再启用。
- 便利贴墙应先保持 `NIUREN_NOTES_ENABLED=false`；执行 `004-niuren-notes.sql` 并完成第 10 节的统一留言审核 Access 配置后再启用。
- 合成大牛崽排行榜要求 `AUTH_ENABLED=true` 且站内账号认证、数据库和 `BETTER_AUTH_SECRET` 配置完整。认证关闭时游戏仍可离线游玩，但排行榜会明确显示未开放，不应把这种状态误判为排行榜已上线。
- 不要把 `.env` 粘贴到 Issue、日志、截图或提交记录中。

可以只检查 Compose 配置是否合法而不打印展开后的秘密：

```bash
docker compose config --quiet
```

## 6. 启动数据库和网站

### 6.1 单独同步音乐文件

音频、首页视频与 OSS 加速资源统一按 [音视频维护说明](docs/MEDIA_MAINTENANCE.md) 操作。`npm run media:sync` 完成 OSS 增量上传和两条加速校验；日常发布已自动包含此步骤。下方 rsync 只维护 VPS 主站兜底，不会更新 OSS，也不能替代媒体发布检查。

Git 仓库只保存 `content/music.json`，不保存 MP3。先在本地确认内容完整，再预览同步差异：

```bash
npm run verify:content
ssh YOUR_VPS_USER@YOUR_VPS_HOST 'mkdir -p /opt/niuren/public/audio'
rsync -avhn --exclude='.gitkeep' public/audio/ YOUR_VPS_USER@YOUR_VPS_HOST:/opt/niuren/public/audio/
```

确认 dry-run 的目标路径只有 `/opt/niuren/public/audio/`，再执行增量同步；保留旧音乐供旧页面和回滚版本使用：

```bash
rsync -avh --progress --exclude='.gitkeep' public/audio/ YOUR_VPS_USER@YOUR_VPS_HOST:/opt/niuren/public/audio/
rsync -avhnc --exclude='.gitkeep' public/audio/ YOUR_VPS_USER@YOUR_VPS_HOST:/opt/niuren/public/audio/
```

最后一条校验命令不应列出文件差异。它会计算校验和，速度比普通 dry-run 慢，但可以发现传输不完整。文件名必须与 `content/music.json` 中的 `src` 完全一致，包括空格和大小写。

VPS 不需要安装 Node.js 或运行 `npm ci`；内容校验在本地和 CI 完成。可以在 VPS 查看最终文件数量与体积：

```bash
cd /opt/niuren
find public/audio -maxdepth 1 -type f -name '*.mp3' | wc -l
du -sh public/audio
```

如果暂时不发布音乐，应把 `content/music.json` 的 `enabled` 改为 `false` 并清空 `tracks`。GitHub 构建使用 `ALLOW_MISSING_AUDIO_FILES=true`，因为私有音频永远不进入构建上下文；正式运行时仍由 VPS 挂载目录提供文件。

### 6.2 登录 GHCR（私有容器包需要）

如果 GitHub Packages 中的 `niuren` 容器包是私有的，创建一个仅含 `read:packages` 权限的 Personal Access Token，然后在 VPS 执行：

```bash
read -rsp "GHCR read token: " ghcr_token
printf '%s' "${ghcr_token:?}" | docker login ghcr.io -u wtfllix --password-stdin
unset ghcr_token
```

不要把 Token 直接写进命令行、`.env`、Compose 或 Git。公开容器包可以跳过登录。

### 6.3 拉取镜像并启动

```bash
cd /opt/niuren
docker compose pull web
docker compose up -d
docker compose ps
curl --fail http://127.0.0.1:3000/health
```

健康接口应返回包含 `"status":"ok"` 的 JSON。

如果返回 503 且包含 `"configuration":"invalid"`，优先检查数据库、Cookie 密钥和已开启功能所需的环境变量。留言开启时还必须启用站内登录并分配管理员角色。

Compose 的安全边界：

- Web 仅发布到宿主机 `127.0.0.1:3000`
- PostgreSQL 仅发布到宿主机 `127.0.0.1:5432`
- Web 镜像由 GHCR 拉取，VPS 不保存 Docker 构建缓存
- `/opt/niuren/public/audio` 只读挂载到容器 `/app/public/audio`
- Web 容器使用只读文件系统、丢弃 Linux capabilities，并限制资源
- 评分、嘉宾留言、行程留言、便利贴和匿名访客数据保存在 Docker 命名卷 `rating-data`
- 日志自动轮转，避免无限占满磁盘

首次创建数据库卷时会按编号自动执行 `deploy/postgres/001-ratings.sql` 至 `028-champions-shanghai-playoffs.sql`。已有数据卷不会自动重跑 initdb；日常发布脚本会检查所需结构，先备份再应用缺失的迁移。

## 7. 配置 Cloudflare Origin Certificate

在 Cloudflare 控制台进入：

`SSL/TLS → Origin Server → Create Certificate`

证书主机名至少包含：

- `niu123.net`
- `*.niu123.net`（如果使用 `www` 或其他子域名）

在 VPS 保存证书和私钥：

```bash
sudo install -d -m 700 /etc/nginx/ssl
sudo nano /etc/nginx/ssl/niuren-origin.pem
sudo nano /etc/nginx/ssl/niuren-origin-key.pem
sudo chmod 644 /etc/nginx/ssl/niuren-origin.pem
sudo chmod 600 /etc/nginx/ssl/niuren-origin-key.pem
sudo chown root:root /etc/nginx/ssl/niuren-origin.pem /etc/nginx/ssl/niuren-origin-key.pem
```

Origin Certificate 只用于 Cloudflare 到源站的连接，不是普通浏览器直接访问源站时使用的公共证书。

## 8. 配置 Cloudflare 真实访客 IP

Nginx 只有在明确的 Cloudflare IP 段上才应信任 `CF-Connecting-IP`。生成配置：

```bash
set -euo pipefail
cf_v4_file="$(mktemp)"
cf_v6_file="$(mktemp)"
cf_nginx_file="$(mktemp)"
curl -fsSL https://www.cloudflare.com/ips-v4 -o "${cf_v4_file:?}"
curl -fsSL https://www.cloudflare.com/ips-v6 -o "${cf_v6_file:?}"
awk 'NF { print "set_real_ip_from " $0 ";" }' "${cf_v4_file:?}" > "${cf_nginx_file:?}"
awk 'NF { print "set_real_ip_from " $0 ";" }' "${cf_v6_file:?}" >> "${cf_nginx_file:?}"
test "$(wc -l < "${cf_nginx_file:?}")" -ge 10
sudo install -d -m 755 /etc/nginx/snippets
sudo install -m 644 "${cf_nginx_file:?}" /etc/nginx/snippets/cloudflare-real-ip.conf
rm -f "${cf_v4_file:?}" "${cf_v6_file:?}" "${cf_nginx_file:?}"
```

Cloudflare IP 段可能调整。应定期对照官方列表更新，更新后始终先运行 `sudo nginx -t` 再重载。

## 9. 安装 Nginx 站点配置

```bash
cd /opt/niuren
sudo install -m 644 deploy/nginx/rate-limit.conf /etc/nginx/conf.d/00-niuren-rate-limit.conf
sudo install -m 644 deploy/nginx/niuren.conf.example /etc/nginx/sites-available/niuren.conf
sudo nano /etc/nginx/sites-available/niuren.conf
```

至少修改：

- 两处 `server_name example.com www.example.com`
- `ssl_certificate` 与 `ssl_certificate_key` 路径

启用站点：

```bash
sudo ln -s /etc/nginx/sites-available/niuren.conf /etc/nginx/sites-enabled/niuren.conf
sudo rm /etc/nginx/sites-enabled/default
sudo nginx -t
sudo systemctl reload nginx
```

如果软链接已存在，不要重复创建；直接修改配置并执行后两条验证命令即可。

当前模板已经包含：

- 每 IP 请求与连接数限制
- 评分、嘉宾留言、便利贴及访客统计接口的请求体限制和方法白名单
- 静态图片、音频与 Next.js 构建文件的长期缓存；静态资源 404 不会被长期缓存
- 普通页面仅允许 GET/HEAD，且 HTML/RSC 必须重新验证，避免跨版本缓存旧构建引用
- 从 `/opt/niuren/runtime/next-static/current` 提供当前与上一版本的 Next.js 构建资源
- 反向代理真实协议和访客 IP
- 清除客户端传入的 `CF-Connecting-IP`，应用只采用 Nginx 重写的 `X-Real-IP`

除经过站内登录和管理员角色验证的 `/api/manage/comments`、`/api/manage/danmu-hot` 外，不要把生产环境的 `/api/manage/*` 放行。Nginx 的方法限制是额外防线。

## 10. 配置 Cloudflare

### DNS

- `A`：`@` → VPS IPv4，代理状态开启（橙色云）
- `AAAA`：仅在 VPS 正确配置 IPv6 时添加
- `CNAME`：`www` → `niu123.net`，代理状态开启（如果需要 www）

### SSL/TLS

- 加密模式设置为 **Full (strict)**
- 开启 Always Use HTTPS
- 不要使用 Flexible 模式

### 缓存

- `/api/*` 和 `/health`：绕过缓存
- `/_next/static/*`、`/images/*`、`/audio/*`：允许长期缓存
- 不要为 `/_next/static/*` 的 404 响应设置长期缓存
- 第一版不建议额外启用全站 `Cache Everything`，避免内容发布后仍显示旧 HTML

如果设置了 GitHub Actions 变量 `NEXT_PUBLIC_CF_BEACON_TOKEN`，下一次推送 `main` 并生成新镜像后 Cloudflare Web Analytics 才会加载。

### 安全

- 开启 Cloudflare 托管 WAF 规则
- 对评分 PUT、嘉宾留言 POST 和便利贴 POST 接口设置合理的边缘限频
- 开启机器人与 DDoS 防护
- 将源站 80/443 防火墙来源限制为 Cloudflare IP 段

### 站内管理员权限

管理后台使用站内邮箱登录和 `auth_users.role='admin'`，不再依赖 Cloudflare Access JWT。首次切换、指定用户授权、撤权和回滚步骤见 [ADMIN_ACCESS.md](docs/ADMIN_ACCESS.md)。发布会备份后应用 041 迁移，现有账号默认 `user`，需要显式给已验证的账号授权；确认站内权限有效后再移除 Access 策略。

公开留言和便利贴仍先进入 `pending`，通过 `/manage/comments` 审核后公开。生产启用这两个功能前必须开启 `AUTH_ENABLED=true`，并完成管理员授权。

### 主播工作台登录

主播工作台使用站内共享密码和 HttpOnly 会话 Cookie，不再依赖 Cloudflare Access。Cloudflare Access 可作为额外入口保护；若保留，不要拦截以下路径：

- `niu123.net/danmu/studio*`
- `niu123.net/api/v1/danmu/studio/*`

如果旧 Access 应用曾覆盖这些路径，需要移除对应路径或增加范围严格的 Bypass 策略，否则主播会在看到站内密码页之前先被 Cloudflare 拦截。登录成功后 Cookie 默认有效 30 天；修改 `DANMU_STUDIO_PASSWORD` 或会话签名密钥会使现有登录失效。

### 弹幕审计接入

访问正式站点的 `/danmu/audit`。未认证时进入 `/danmu/audit/login`。先在监听器发布含 `audit-frequency` 的 V1.1 版本，并确认老接口使用现有管理凭证正常工作。为监听器配置独立的 `DANMU_READONLY_API_TOKEN`，使用不同于 `ADMIN_API_TOKEN` 的随机值。通过已有受信任配置或管理渠道确认内部房间 UUID。

在 VPS 的主站私有 `.env` 配置以下服务端变量。Compose 仅将它们传入 `web`。缺少认证配置时审计入口拒绝登录，主站可正常启动。

| 变量 | 配置 |
| --- | --- |
| `DANMU_AUDIT_PASSWORD` | 独立共享密码，最多 128 个字符 |
| `DANMU_AUDIT_SESSION_SECRET` | 独立随机密钥，至少 32 个字符 |
| `DANMU_AUDIT_API_BASE_URL` | 仅填 origin。内部 HTTP 固定为 `http://danmu-listener:3000`，也支持证书可验证的 HTTPS |
| `DANMU_AUDIT_API_TOKEN` | 与监听器的 `DANMU_READONLY_API_TOKEN` 相同 |
| `DANMU_AUDIT_ROOM_ID` | 监听器内部房间 UUID |

#### 同机网络

发布前由部署人员确认生产网络。若使用 HTTP，创建外部网络 `docker network create --internal danmu-audit`。将监听器的应用服务接入该网络并设置 `danmu-listener` 别名。两个应用仍连接原项目网络，数据库继续仅连接各自原网络。主站覆盖文件由日常发布脚本同步到 VPS。

首次使用覆盖文件时，确认 VPS 已有该文件，再在主站 `.env` 配置 `COMPOSE_FILE=compose.yaml:deploy/compose.danmu-audit.yaml`。已有自定义覆盖文件时，将新路径附加到现有覆盖列表。这样发布和回滚中的 `docker compose` 都会使用同一组文件。使用 `docker compose config --quiet` 验证，避免输出渲染后的凭证。

从 Web 容器内检查 `danmu-listener` DNS、容器间连通及两条只读 GET。验证凭证时由容器内进程读取环境变量，输出只保留 HTTP 状态。隔离条件不足时使用证书和主机名均可验证的 HTTPS origin。

#### Nginx 与 Cloudflare

将示例中的六个审计精确 `location` 合并进实际站点 TLS 配置。三个 POST 分别放行登录、退出及历史查询。审计路径禁用代理缓存，并对所有状态发送 `Cache-Control: private, no-store`。保留原站点其余方法限制与真实 IP 转发。运行 `sudo nginx -t` 后再 reload。日常发布脚本同步此模板，审计规则需要在实际生效配置中确认。

在 Cloudflare 为两个页面和四个 API 配置 Cache Rule，选择 **Bypass cache**，并确保最后匹配的缓存资格规则保留此设置。可用以下精确路径集合。对同一路径连续发请求，检查 `Cache-Control` 及 `CF-Cache-Status`，确认没有缓存命中。 [Cloudflare Cache Rules 设置](https://developers.cloudflare.com/cache/how-to/cache-rules/settings/) · [规则顺序](https://developers.cloudflare.com/cache/how-to/cache-rules/order/)

```text
http.request.uri.path in {
  "/danmu/audit" "/danmu/audit/login"
  "/api/v1/danmu/audit/login" "/api/v1/danmu/audit/logout"
  "/api/v1/danmu/audit/messages" "/api/v1/danmu/audit/hot"
}
```

监听器侧若有请求日志或代理日志，对两条审计路由省略查询字符串和 Authorization。主站审计精确路径关闭 Nginx access log，HMAC、密码、只读令牌和搜索内容不得写入调试日志。

#### 发布验收与回滚

按第 0 节提交并运行 `./scripts/deploy-remote.sh`。上线后通过正式 HTTPS 验证匿名跳转、API 401、Secure Cookie、登录和退出、微秒游标续页、双榜单、空窗口、429 退避。再核对监听器实际保留期、采集缺口、2 秒轮询负载、30 天纯关键词查询耗时，以及主站公开弹幕与主播工作台。

如需立即停用审计，清空主站审计密码或签名密钥并重建 `web`，使现有审计会话失效。如需回滚主站代码，按第 15 节恢复上一可用 Web SHA 并验证健康检查。保留部署前的 Nginx 配置与 Cloudflare 规则，以便恢复。主站审计没有数据库迁移。监听器回滚前先停用主站审计，保留原有管理凭证。

## 11. 上线验收

先从服务器检查：

```bash
cd /opt/niuren
docker compose ps
docker compose logs --tail=100 web
docker compose logs --tail=100 db
curl --fail http://127.0.0.1:3000/health
sudo nginx -t
curl --fail https://niu123.net/health
```

再用浏览器逐项检查：

- 首页、嘉宾列表、夯拉榜、互动默契评分和“想对牛人说”正常打开
- 桌面端主导航常驻“主页、想对牛人说、夯拉榜、直播弹幕、牛人直播间、更多”，“更多”可访问行程评分和反馈建议
- 手机端主导航保持单行五列，“更多”底部抽屉可按分类访问除主页外的全部入口，且不会遮挡或无法关闭
- 当前站内页面高亮正确；外部链接带 `↗` 并在新标签页打开
- 时间轴节点弹窗能够打开与关闭
- Bilibili 链接跳转正确
- 互动默契评分能提交、刷新后仍保留
- 互动默契评分中的嘉宾条目可打开留言弹窗，首页弹幕墙只展示审核通过的留言
- 便利贴墙初始显示5张已通过内容，继续向下滚动时有贴上墙的进入动画
- 便利贴昵称可以重复；提交后提示等待审核，内容不会立即出现在公开墙面
- `/manage/comments` 可以按嘉宾留言、便利贴及审核状态筛选；待审核内容可单条处理或多选后批量通过、批量拒绝
- 便利贴审核通过后出现在公开墙面，拒绝后不会公开；重复执行 `004-niuren-notes.sql` 不会重置人工审核结果
- 便利贴墙可在“按时间”和“按点赞”之间切换，继续滚动时仍保持当前排序方式
- 首页显示匿名小牛崽累计人数，同一浏览器刷新不会重复增加
- 手机端导航、弹窗和播放器没有遮挡
- `/manage` 和 `/manage/music` 在正式域名返回 404
- `/privacy` 可以打开，页脚隐私入口和纠错/删除渠道正确
- 首次进入页面不会自动请求音乐；主动播放后从歌曲第 10 秒开始
- 页面源代码中的 canonical、Open Graph 与 sitemap 使用正式域名
- HTTPS 证书有效，HTTP 会跳转到 HTTPS
- `robots.txt` 与 `sitemap.xml` 正常访问

安全响应头抽查：

```bash
curl --head https://niu123.net/
```

应能看到 CSP、HSTS、`X-Content-Type-Options`、`X-Frame-Options` 等响应头。

## 12. 日常发布内容

内容管理必须在本地完成：

1. 本地运行 `npm run dev`
2. 在 `/manage`、`/manage/home` 或 `/manage/music` 保存内容
3. 执行 `npm run verify:content`、Lint、测试和带正式域名的生产构建
4. 提交 `content/` 与 `public/images/` 的改动
5. 推送 GitHub
6. 等待 GitHub Actions 的 `verify` 与 `publish-image` 成功
7. 如果音乐有变化，先把新增文件同步到 VPS，但暂时不要删除旧文件
8. VPS 拉取新 Web 镜像并通过健康检查
9. 新版本稳定后，再按 6.1 节使用 `--delete` 清理 VPS 上不再引用的旧音乐

第 7 步的增量同步不使用 `--delete`，避免旧版本页面在切换镜像前引用的歌曲短暂变成 404：

```bash
rsync -avh --progress --exclude='.gitkeep' public/audio/ YOUR_VPS_USER@YOUR_VPS_HOST:/opt/niuren/public/audio/
```

VPS 更新：

```bash
cd /opt/niuren
git pull --ff-only origin main
docker compose pull web
docker compose up -d web
curl --fail http://127.0.0.1:3000/health
docker image prune -f
```

如果本次发行修改了 `deploy/nginx/`，不要直接覆盖已经填写域名和证书路径的线上配置。使用 `sudo diff -u` 对照模板手动合并，随后运行 `sudo nginx -t`，成功后才能重载 Nginx。

发布脚本会在 VPS 的 `runtime/next-static/releases/` 下创建静态资源集合，每个集合同时包含待发布镜像和发布前镜像的 `/.next/static`，再原子切换 `runtime/next-static/current`。Nginx 的 `/_next/static/` 必须按模板从该目录提供文件，才能让发布前已经打开的标签页继续加载上一版本资源。首次启用时应先运行一次新版发布脚本生成目录，再手动合并 Nginx 配置并重载；不要在发布前删除当前或上一 Web 镜像。

如果本次发行新增或修改了 `deploy/postgres/` 迁移，不能只拉取 Web 镜像。日常发布应使用第 0 节脚本同步迁移文件，在重建 Web 容器前自动检查结构、备份、执行并核对迁移结果；手动部署时应按同样顺序操作。

人物 JSON、图片、弹幕、文案和音乐配置都会进入 GHCR 镜像，所以这些内容变化必须等待 Actions 生成新镜像，不能只重启容器。实际 MP3 位于 VPS 挂载目录，文件变化无需重建镜像，但 `content/music.json` 变化仍需要新镜像。

如果 Cloudflare 曾缓存 HTML，发布后清理对应页面缓存；带文件名版本的图片和音频通常无需全站清缓存。

## 13. PostgreSQL 备份

代码、内容 JSON 与公开图片由 Git 保存；音乐文件、访客评分、嘉宾留言、便利贴和匿名访客计数不在 Git 中，必须单独备份。

创建备份：

```bash
cd /opt/niuren
install -d -m 700 backups
backup_stamp="$(date -u +%Y%m%dT%H%M%SZ)"
test -n "${backup_stamp:?}"
docker compose exec -T db pg_dump -U niuren -d niuren --format=custom > "backups/niuren-${backup_stamp}.dump"
docker compose exec -T db pg_restore --list < "backups/niuren-${backup_stamp}.dump" > /dev/null
```

将备份复制到另一台机器或对象存储；只保存在同一台 VPS 上不能防止磁盘故障。

建议至少每日备份，并定期实际演练恢复。

### 恢复数据库

恢复会覆盖当前全部 PostgreSQL 数据，包括评分、访客计数、嘉宾留言、便利贴及其审核记录。先停止 Web、再次备份当前数据库，并确认恢复文件路径无误：

```bash
cd /opt/niuren
docker compose stop web
docker compose exec -T db pg_restore -U niuren -d niuren --clean --if-exists < backups/CONFIRMED-BACKUP.dump
docker compose up -d web
curl --fail http://127.0.0.1:3000/health
```

不要运行 `docker compose down -v`，其中 `-v` 会删除包含全部 PostgreSQL 数据的持久卷。

## 14. 数据库迁移

新增 SQL 迁移前必须备份。当前迁移是幂等的，可以这样执行：

```bash
cd /opt/niuren
docker compose exec -T db psql -v ON_ERROR_STOP=1 -U niuren -d niuren < deploy/postgres/001-ratings.sql
docker compose exec -T db psql -v ON_ERROR_STOP=1 -U niuren -d niuren < deploy/postgres/002-visitors.sql
docker compose exec -T db psql -v ON_ERROR_STOP=1 -U niuren -d niuren < deploy/postgres/003-comments.sql
docker compose exec -T db psql -v ON_ERROR_STOP=1 -U niuren -d niuren < deploy/postgres/004-niuren-notes.sql
docker compose exec -T db psql -v ON_ERROR_STOP=1 -U niuren -d niuren < deploy/postgres/005-niuren-note-likes.sql
docker compose exec -T db psql -v ON_ERROR_STOP=1 -U niuren -d niuren < deploy/postgres/006-niuren-note-pins.sql
docker compose exec -T db psql -v ON_ERROR_STOP=1 -U niuren -d niuren < deploy/postgres/007-event-comments.sql
docker compose exec -T db psql -v ON_ERROR_STOP=1 -U niuren -d niuren < deploy/postgres/008-event-ratings.sql
docker compose exec -T db psql -v ON_ERROR_STOP=1 -U niuren -d niuren < deploy/postgres/009-danmu-hot-ranking.sql
docker compose exec -T db psql -v ON_ERROR_STOP=1 -U niuren -d niuren < deploy/postgres/010-danmu-hot-session-counts.sql
```

`004-niuren-notes.sql` 仅在 `niuren_notes` 为空时写入 10 条初始便利贴，其中 5 条公开、5 条待审核；已有数据时不会再次插入。迁移会把尚未人工处理的对应5条初始内容转入待审核，管理员处理后再次执行不会重置审核结果。

日常发布脚本会检测 `005` 至 `010` 的表、字段及索引；缺失时自动生成完整备份、校验备份并在单个事务中执行对应迁移。上面的手动命令仍用于首次部署、故障排查或补跑更早的迁移。

`010-danmu-hot-session-counts.sql` 把弹幕热榜从按自然日改为按直播场次归档：历史按日计数会一次性回填为带标记的“伪场次”；真实场次首次写入时会删除与其起止日期重叠的伪场次，避免迁移时正在进行（包括跨零点）的直播被重复累计。跨零点的直播此后不再被拆成两天。

以后增加迁移文件时按编号依次执行，并在发布记录中注明。不要假设把文件放进 `docker-entrypoint-initdb.d` 就会作用于已有数据卷。

`019-champions-coin-thresholds.sql` 将竞猜硬币门槛调整为银币 10 分、金币 18 分、钻石 27 分，并修正已有积分记录的硬币等级。已有数据卷升级时应先备份，再执行：

```bash
docker compose exec -T db psql -v ON_ERROR_STOP=1 -U niuren -d niuren < deploy/postgres/019-champions-coin-thresholds.sql
```

`020-account-avatars.sql` 增加由 PostgreSQL 持久化的用户头像数据。已有数据卷升级时应先备份，再执行：

```bash
docker compose exec -T db psql -v ON_ERROR_STOP=1 -U niuren -d niuren < deploy/postgres/020-account-avatars.sql
```

`021-account-honors.sql` 增加用户已获得荣誉和居住许可展示顺序，并为现有账号补发“正式入住”。日常发布脚本会在迁移前自动备份并执行该文件；手动恢复环境时可执行：

```bash
docker compose exec -T db psql -v ON_ERROR_STOP=1 -U niuren -d niuren < deploy/postgres/021-account-honors.sql
```

`022-account-checkins.sql` 增加每日打卡事实表；签到日期由服务端按 Asia/Shanghai 计算，不回填历史签到。日常发布脚本会先备份再执行；手动恢复环境时可执行：

```bash
docker compose exec -T db psql -v ON_ERROR_STOP=1 -U niuren -d niuren < deploy/postgres/022-account-checkins.sql
```

`023-account-resident-status.sql` 为账号增加可选的居民身份展示偏好。`NULL` 表示自动使用累计签到解锁的最高身份；无需回填旧用户。日常发布脚本会先备份再执行；手动恢复环境时可执行：

```bash
docker compose exec -T db psql -v ON_ERROR_STOP=1 -U niuren -d niuren < deploy/postgres/023-account-resident-status.sql
```

`024-account-niu-address.sql` 为账号增加可保存的牛棚住址。旧账号保持 `NULL`，用户首次修改住址并保存时写入；日常发布脚本会先备份再执行。手动恢复环境时可执行：

```bash
docker compose exec -T db psql -v ON_ERROR_STOP=1 -U niuren -d niuren < deploy/postgres/024-account-niu-address.sql
```

`025-champions-shanghai-schedule.sql` 将上海冠军赛小组赛开幕赛程替换为 2026 年 9 月 24–27 日的八场 BO3，比分清空、状态设为未开始。迁移通过 `site_data_migrations` 只执行一次，后续人工更新赛程和赛果不会在发布时被重置。日常发布脚本会先备份再执行；手动恢复环境时可执行：

```bash
docker compose exec -T db psql --single-transaction -v ON_ERROR_STOP=1 -U niuren -d niuren < deploy/postgres/025-champions-shanghai-schedule.sql
```

`026-account-live-checkin.sql` 为 `user_checkins` 增加首次签到来源（历史记录默认 `manual`），并增加只存 SHA-256 hash 的直播联动码表。日常发布脚本会检查表、字段和约束，备份后执行。手动恢复环境时可执行：

```bash
docker compose exec -T db psql --single-transaction -v ON_ERROR_STOP=1 -U niuren -d niuren < deploy/postgres/026-account-live-checkin.sql
```

### 从 v1.0.x 升级到 v1.1.0

已有数据卷不会自动执行 `004-niuren-notes.sql`，按以下顺序升级：

1. 按第13节创建并校验 PostgreSQL 备份。
2. 拉取 v1.1.0 代码，但暂时保持 `NIUREN_NOTES_ENABLED=false`。
3. 手动执行 `004-niuren-notes.sql`。
4. 对照新版 Nginx 模板加入 `/api/v1/notes` 路由，并执行 `sudo nginx -t` 后重载。
5. 确认站内邮箱登录可用，应用 041 迁移并给指定账号分配管理员角色。
6. 设置 `NIUREN_NOTES_ENABLED=true`，拉取并重建 Web 容器。
7. 按第11节验证便利贴提交、统一审核和公开展示的完整流程。

迁移后可先确认状态分布：

```bash
docker compose exec -T db psql -U niuren -d niuren -c "SELECT status, COUNT(*) FROM niuren_notes GROUP BY status ORDER BY status;"
```

## 15. 回滚

Web 镜像会同时保留 `latest` 和 `sha-*` 标签。回滚时先在 GitHub Actions 或 Packages 页面找到确认可用的提交标签，然后编辑 VPS `.env`：

```dotenv
IMAGE_TAG=sha-确认过的短提交哈希
```

再拉取并重建 Web 容器：

```bash
cd /opt/niuren
docker compose pull web
docker compose up -d web
curl --fail http://127.0.0.1:3000/health
```

恢复最新版时把 `IMAGE_TAG` 改回 `latest` 并重复上述命令。数据库结构发生变化时不能盲目回滚镜像，应先确认旧版本是否兼容新结构；必要时使用经过验证的数据库备份恢复。

## 16. 日志与故障排查

| 现象 | 优先检查 |
| --- | --- |
| Nginx 返回 502 | `docker compose ps`、Web 日志、`127.0.0.1:3000/health` |
| `docker compose pull web` 无权限 | GHCR 包是否私有、VPS 是否用 `read:packages` Token 登录 |
| GHCR 没有新镜像 | GitHub Actions 的 `verify`、`publish-image` 是否全部成功 |
| 评分显示不可用 | DB 是否健康、`RATINGS_ENABLED`、数据库密码、迁移是否执行 |
| 首页不显示小牛崽人数 | DB 是否健康、`VISITOR_COUNTER_ENABLED`、`002-visitors.sql` 是否执行 |
| 节点弹窗不显示留言区 | DB 是否健康、`COMMENTS_ENABLED`、`003-comments.sql` 和 Access 环境变量是否配置 |
| 便利贴墙提示尚未开放 | DB 是否健康、`NIUREN_NOTES_ENABLED`、`004-niuren-notes.sql` 和 Access 环境变量是否配置 |
| 弹幕热榜提示尚未开放 | DB 是否健康、`DANMU_HOT_RANKING_ENABLED`、`009` 和 `010` 迁移是否执行 |
| 留言审核页返回 404/401 | 站内会话是否有效，用户 role 是否为 admin、邮箱是否验证且未封禁 |
| 公告管理页可打开，但提示没有管理权限 | 同一个 Access 应用是否同时覆盖 `/manage/announcements*` 与 `/api/manage/announcements*`；补充 API 路径后重新通过 Access 登录并刷新 |
| 页面还是旧内容 | `IMAGE_TAG`、是否拉取新镜像、是否命中 Cloudflare HTML 缓存 |
| 发布后旧标签页提示页面无法加载 | `runtime/next-static/current` 是否包含当前与上一构建、Nginx 是否仍把 `/_next/static/` 代理到单一 Web 容器 |
| canonical 域名不正确 | Actions 工作流中的 `NEXT_PUBLIC_SITE_URL` 和 `publish-image` 构建记录 |
| 图片或音乐 404 | `content/` 路径与 `public/` 文件是否同时提交 |
| `/health` 返回配置无效 | `.env` 中数据库地址、功能开关和 Cookie 密钥是否为正式值 |
| `/manage` 返回 404 | 生产环境的预期安全行为 |
| 容器不断重启 | `docker compose logs --tail=200 web` 与容器健康状态 |

常用命令：

```bash
docker compose ps
docker compose logs --tail=200 web
docker compose logs --tail=200 db
docker stats --no-stream
df -h
sudo journalctl -u nginx --since "30 minutes ago"
```

日志或截图发给他人前先检查是否含 IP、路径、域名后台信息或其他敏感数据。

## 17. V1.1 最终发布检查表

- [ ] 人物资料、图片和公开文案已经核对
- [ ] 所有 Bilibili、社交链接和日期已核验
- [ ] 图片、音乐与文字具有合适的使用权限
- [ ] 纠错/删除申请渠道可用
- [ ] GitHub 仓库可见性符合素材授权范围
- [ ] `.env`、证书私钥和 Token 没有进入 Git
- [ ] `npm run verify:content`、Lint、全部测试和正式域名生产构建全部通过
- [ ] Actions 工作流中的 `NEXT_PUBLIC_SITE_URL` 与 VPS `.env` 完全一致
- [ ] GitHub Actions 全部通过
- [ ] GHCR 中存在 `latest` 和本次提交的 `sha-*` 镜像
- [ ] VPS 能拉取 GHCR 镜像，音乐目录已只读挂载
- [ ] 音乐 rsync 校验无差异，文件数量与本地播放列表一致
- [ ] PostgreSQL 已备份且备份可读取
- [ ] Docker 容器健康，Nginx 配置测试通过
- [ ] Cloudflare DNS 已代理，SSL 为 Full (strict)
- [ ] 源站防火墙仅保留必要端口
- [ ] 正式域名首页、嘉宾、夯拉榜、互动默契评分和“想对牛人说”已验收
- [ ] 桌面端常驻导航、“更多”菜单、当前页高亮和外链行为已验收
- [ ] 手机端单行五列导航及“更多”分类底部抽屉已验收
- [ ] 隐私说明页、纠错/删除渠道和页脚入口已验收
- [ ] 同一浏览器刷新首页不会重复增加小牛崽人数
- [ ] 便利贴提交后进入待审核，审核通过后才公开，昵称重复不影响提交
- [ ] 统一审核页能够筛选并处理嘉宾留言和便利贴
- [ ] 正式环境人物和音乐管理页返回 404，统一留言审核页必须通过站内管理员权限检查
- [ ] 手机和桌面端均已检查
- [ ] 发行提交完成且本地工作区干净
- [ ] 已创建 `v1.1.0` Git 标签

完成以上项目后，V1.1 即具备正式发行条件。

## 牛棚语音受限线上测试

用户明确授权后，干净的 main 发布副本提交牛棚功能，再按第0节执行发布脚本。使用 `NIUREN_VOICE_ENV_FILE=/绝对路径/受限测试配置 ./scripts/deploy-remote.sh` 显式启用本次语音发布。配置只含 KOOK 语音与测试字段，不含数据库密码，保持 VOICE_INVITE_SMOKE_VERIFIED=false。脚本对034先备份、校验备份再迁移；启用 `/kook` 的服务器端测试口令门禁和同SHA独立Worker，校验健康，失败恢复旧环境/镜像。其他已有业务配置保留。不要将测试配置或口令提交。普通账号PC/移动端隐私和直达测试通过后才能公开开放。详细配置与验收见 docs/voice/V1.md、SMOKE_TEST.md。
