# 本地镜像环境导入与部署交接指南

本文用于接到“使用最近一周的网站备份，在本机建立独立镜像环境”的 Agent。目标是导入到全新目录并只做本地部署，不改动现有开发目录，不连接或改写生产环境。

交给另一个 Agent 时可以直接使用下面这段任务说明：

```text
读取 docs/LOCAL_MIRROR_IMPORT_HANDOFF.md，并按其中流程执行。
备份路径：<用户提供>
解密密钥：<没有则写无>
动态上传卷快照目录：<用户提供或写未提供>
只部署到本机 /home/lx/niuren-local，不访问生产，不执行远程发布。
完成后保持服务运行，并报告实际验证和未验证范围。
```

## 0. 先确认边界

- 本任务只允许本机操作，不运行 `scripts/deploy-remote.sh`。
- 不读取或打印 `.deploy-target`，不 SSH 到 VPS，不推送 Git，不发布镜像。
- 不修改 `/home/lx/niuren` 中的现有工作。
- 不把生产 `.env`、数据库连接串、备份明文或用户数据写入 Git、日志、截图和回复。
- 不使用 `docker compose down -v`。该命令会删除数据库和上传卷。
- 备份恢复只能进入全新的本地数据库。禁止把本地 Web 指向生产数据库。
- 没有实际验证的项目必须标记为“未验证”。

## 1. 输入与建议目录

开始前向用户取得以下信息：

| 输入 | 必需 | 说明 |
| --- | --- | --- |
| 最近一周的完整备份路径 | 是 | 例如 `.tar.gz`、`.tgz` 或 `.zip` |
| 备份解密密钥 | 条件必需 | 只有 `.age` 文件且没有可用明文时才需要 |
| 弹幕数据源配置 | 条件必需 | Compose 要求三项 `DANMU_*` 配置 |
| 动态上传卷快照 | 完整镜像必需 | `announcement-images`、`cinema-covers`、`companion-store-data` |

先验证 WSL 的 Docker 环境：

```bash
docker --version
docker compose version
docker run --rm hello-world
```

Docker 不可用时，先让用户在 Windows 安装 Docker Desktop，并启用当前 WSL 发行版的 WSL Integration。不要用 Podman 或源码开发服务器冒充 Docker 镜像验收。

导入基线按以下规则选择：

| 目标 | 站点源码 | 数据库 | 建议 |
| --- | --- | --- | --- |
| 复现最近一周线上状态 | 使用备份内 `site.tar.gz` | 恢复备份数据库 | 默认方案 |
| 验证当前最新代码 | 使用 `/home/lx/niuren` 当前提交 | 恢复最近备份数据库 | 另做迁移评估，不属于本指南默认流程 |

不要混用两套源码和数据库后直接宣称“镜像一致”。

建议使用以下独立路径：

```text
/home/lx/niuren-local       新站点与 Compose 运行目录
/home/lx/niuren-import      临时解包目录
/home/lx/niuren-local-logs  本地检查记录，可选
```

不要直接解压到 `/home/lx/niuren`。该目录是用户当前开发工作区，且已有 `.env.local`、`.next` 和未忽略的本地状态。

Compose 固定使用独立项目名：

```text
niuren-local
```

项目名决定命名卷前缀。所有 `docker compose` 命令都写 `--project-name niuren-local`，避免复用其他目录的数据卷。

## 2. 识别最近一周的备份

先记录文件时间、大小和哈希，不读取内容：

```bash
BACKUP_ARCHIVE=/absolute/path/to/recent-niuren-backup.tar.gz
stat "$BACKUP_ARCHIVE"
sha256sum "$BACKUP_ARCHIVE"
```

确认文件日期在最近一周。日期不符时停止，向用户重新确认文件，不要使用旧的 `niuren-20260828.tar.gz`。

检查外层压缩包完整性：

```bash
umask 077
test -f "$BACKUP_ARCHIVE"
tar -tzf "$BACKUP_ARCHIVE" >/dev/null
```

列出结构，不输出文件正文：

```bash
tar -tzf "$BACKUP_ARCHIVE" | sed -n '1,160p'
```

旧版备份外层通常包含以下结构，仅作为格式参考：

```text
niuren-YYYYMMDD/
  site.tar.gz
  audio.tar.gz
  db.sql.gz
  db.sql.gz.age
  site.tar.gz.age
  vhost/niu123.net.conf
```

最近一周的备份可能增加命名卷快照。必须按实际文件判断，不要假设格式完全相同。

### 完整镜像的最低要求

| 内容 | 最低要求 | 缺失影响 |
| --- | --- | --- |
| 站点源码 | `package.json`、`package-lock.json`、`Dockerfile`、`compose.yaml`、`deploy/postgres/` | 无法构建等价站点 |
| 音频 | `audio.tar.gz` 或 `public/audio/` | 音乐接口 404 |
| 数据库 | 可读取的 PostgreSQL dump | 账号、评分、留言、预测等数据缺失 |
| 动态上传卷 | 三个命名卷的有效快照 | 公告图、影院封面、陪伴数据不完整 |

如果缺少动态上传卷快照，可以继续验证基础页面，但不能宣称“数据完整镜像”。

## 3. 解包到临时目录

禁止直接覆盖目标目录。先检查目标不存在：

```bash
TARGET=/home/lx/niuren-local
test ! -e "$TARGET"
STAGE="$(mktemp -d /home/lx/niuren-import-XXXXXX)"
chmod 700 "$STAGE"
tar -xzf "$BACKUP_ARCHIVE" -C "$STAGE"
```

如果外层是 `.zip` 而不是 tar，先用 `unzip -l` 检查，再用 `unzip "$BACKUP_ARCHIVE" -d "$STAGE"` 解压。其余完整性检查相同。

找到解包后的根目录：

```bash
BACKUP_ROOT="$(find "$STAGE" -mindepth 1 -maxdepth 1 -type d -print -quit)"
test -n "$BACKUP_ROOT"
printf '%s\n' "$BACKUP_ROOT"
```

检查嵌套归档：

```bash
find "$BACKUP_ROOT" -maxdepth 2 -type f -printf '%f\t%s bytes\n'
```

如果存在嵌套 `site.tar.gz` 和 `audio.tar.gz`，先验证它们：

```bash
gzip -t "$BACKUP_ROOT/site.tar.gz"
gzip -t "$BACKUP_ROOT/audio.tar.gz"
```

解压站点源码到新目录：

```bash
mkdir -m 700 "$TARGET"
tar -xzf "$BACKUP_ROOT/site.tar.gz" -C "$TARGET"
```

检查关键文件：

```bash
test -f "$TARGET/package.json"
test -f "$TARGET/package-lock.json"
test -f "$TARGET/Dockerfile"
test -f "$TARGET/compose.yaml"
test -d "$TARGET/deploy/postgres"
```

恢复音频，不把音频提交到 Git：

```bash
mkdir -p "$TARGET/public/audio"
tar -xzf "$BACKUP_ROOT/audio.tar.gz" -C "$TARGET/public/audio"
find "$TARGET/public/audio" -maxdepth 1 -type f -name '*.mp3' | wc -l
```

如果备份没有单独的音频归档，但站点归档内已有 `public/audio/`，以实际文件为准，不要重复覆盖。

## 4. 保护备份中的秘密

站点备份可能自带 `.env`。旧测试包中已经确认存在该文件，因此最近的备份也要按敏感文件处理。

只列出变量名，不输出值：

```bash
if [ -f "$TARGET/.env" ]; then
  chmod 600 "$TARGET/.env"
  mv "$TARGET/.env" "$TARGET/.env.from-backup"
fi
awk -F= '/^[A-Za-z_][A-Za-z0-9_]*=/{print $1}' "$TARGET/.env.from-backup" | sort
```

规则如下：

- `.env.from-backup` 只作为配置来源，不提交、不截图、不粘贴。
- 本地数据库密码和 Cookie 密钥重新生成。
- 生产数据库地址不能写入本地运行配置。
- 生产管理员密码、令牌和私钥只在必要时临时使用。
- 不需要的外部服务保持关闭。

从模板创建本地 `.env`：

```bash
cd "$TARGET"
cp .env.example .env
chmod 600 .env
openssl rand -hex 32
openssl rand -hex 48
openssl rand -hex 48
```

把随机值分别写入数据库密码、匿名 Cookie 密钥和会话密钥。不要复用备份中的生产值。

## 5. 本地 Compose 配置

推荐从以下基础值开始：

```dotenv
NEXT_PUBLIC_SITE_URL=https://niu123.net
WEB_IMAGE=niuren-backup
IMAGE_TAG=week-local
WEB_PORT=3100
POSTGRES_PORT=5433
AUTH_ENABLED=false
COMMENTS_ENABLED=false
NIUREN_NOTES_ENABLED=false
RATINGS_ENABLED=true
VISITOR_COUNTER_ENABLED=true
DANMU_HOT_RANKING_ENABLED=true
```

还必须使用独立随机值补齐：

```dotenv
POSTGRES_PASSWORD=<新的本地随机值>
RATING_COOKIE_SECRET=<至少32字符的新的本地随机值>
BETTER_AUTH_SECRET=<至少32字符的独立随机值>
DANMU_STUDIO_PASSWORD=<新的本地密码>
DANMU_STUDIO_SESSION_SECRET=<至少32字符的独立随机值>
```

Compose 当前还把以下三个弹幕变量设为必填：

```dotenv
DANMU_API_BASE_URL=<有效数据源>
DANMU_API_TOKEN=<有效只读令牌>
DANMU_EXTERNAL_ROOM_ID=<有效房间号>
```

如果用户没有本地弹幕服务，使用备份中的只读数据源配置前先确认不会产生写入。不要编造看似有效的数据源来绕过检查。无法取得真实配置时，记录“弹幕功能未验证”，不要声称启动完整成功。

不要设置 `COMPOSE_PROFILES=voice`，除非用户明确要求并另有一套隔离的 KOOK 测试配置。

检查 Compose 配置且不打印展开后的秘密：

```bash
cd "$TARGET"
docker compose --project-name niuren-local config --quiet
```

同时检查端口：

```bash
ss -ltn '( sport = :3100 or sport = :5433 )'
```

端口已有监听时更换端口，不要结束不相关的用户进程。

## 6. 构建备份对应镜像

不要直接使用 `latest` 冒充最近一周备份。使用该备份自己的源码构建本地镜像：

```bash
cd "$TARGET"
docker build \
  --build-arg NEXT_PUBLIC_SITE_URL=https://niu123.net \
  --build-arg ALLOW_MISSING_AUDIO_FILES=true \
  -t niuren-backup:week-local .
```

`ALLOW_MISSING_AUDIO_FILES=true` 只用于 Docker 构建。`public/audio` 被 `.dockerignore` 排除，运行时由 Compose 从宿主目录只读挂载。

检查镜像：

```bash
docker image inspect niuren-backup:week-local --format '{{.Id}} {{.Created}}'
```

Compose 中的 `pull_policy: always` 会尝试拉取同名远程镜像。启动本地构建镜像时必须使用 `--pull never`。

## 7. 启动空数据库并恢复备份

先只启动数据库：

```bash
cd "$TARGET"
docker compose --project-name niuren-local up -d --pull always db
docker compose --project-name niuren-local ps db
```

等待健康状态通过。不要使用固定 `sleep` 代替健康检查：

```bash
docker compose --project-name niuren-local exec -T db \
  pg_isready -U niuren -d niuren
```

首次启动会执行 Compose 挂载的迁移。为了避免与备份 dump 冲突，恢复前重建空数据库：

```bash
docker compose --project-name niuren-local exec -T db \
  dropdb -U niuren --if-exists --force niuren
docker compose --project-name niuren-local exec -T db \
  createdb -U niuren -O niuren niuren
```

识别数据库备份类型。禁止删改原始备份。

### 7.1 普通 SQL 备份

旧版格式通常是 `db.sql.gz`。先验证压缩流：

```bash
DB_SQL_GZ="$BACKUP_ROOT/db.sql.gz"
gzip -t "$DB_SQL_GZ"
```

恢复到新库：

```bash
gzip -dc "$DB_SQL_GZ" | \
  docker compose --project-name niuren-local exec -T db \
  psql --single-transaction -v ON_ERROR_STOP=1 -U niuren -d niuren
```

### 7.2 PostgreSQL custom dump

如果备份名以 `.dump` 结尾，先检查目录能否读取：

```bash
DB_DUMP=/absolute/path/to/backup.dump
docker compose --project-name niuren-local exec -T db \
  pg_restore --list < "$DB_DUMP" >/dev/null
```

恢复时忽略原环境的角色和权限：

```bash
docker compose --project-name niuren-local exec -T db \
  pg_restore --no-owner --no-privileges --exit-on-error \
  -U niuren -d niuren < "$DB_DUMP"
```

如果 `.age` 和明文同时存在，优先使用已提供密钥且校验通过的加密文件。没有密钥时才使用用户确认过的明文副本。不要尝试破解。

恢复后只查询结构和计数，不输出个人数据：

```bash
docker compose --project-name niuren-local exec -T db psql \
  -v ON_ERROR_STOP=1 -U niuren -d niuren -c \
  "SELECT current_database(), current_user, to_regclass('public.tournaments'), to_regclass('public.auth_users');"
```

## 8. 恢复动态上传卷

只有备份中存在对应快照时才执行本节。不要用空目录覆盖新卷，也不要把生产卷直接挂到本地。

命名卷应与以下名称一致：

```text
niuren-local_announcement-images
niuren-local_cinema-covers
niuren-local_companion-store-data
```

单卷恢复示例：

```bash
SNAPSHOT=/absolute/path/to/announcement-images.tar.gz
VOLUME=niuren-local_announcement-images
docker volume create "$VOLUME"
docker run --rm \
  -v "$VOLUME:/target" \
  -v "$(dirname "$SNAPSHOT"):/backup:ro" \
  niuren-backup:week-local \
  sh -c "tar -xzf '/backup/$(basename "$SNAPSHOT")' -C /target && chown -R 1001:1001 /target"
```

这里只在一次性恢复容器内使用 root，用于读取受保护的快照并修正卷内文件所有者。恢复结束容器自动退出。分别恢复 `cinema-covers` 和 `companion-store-data`。

先检查压缩包内部是否带顶层目录，避免解成 `/target/announcement-images/...` 的重复层级。

如果备份没有动态卷快照，记录以下限制：

- 公告配图可能缺失。
- 影院封面和用户投稿封面可能缺失。
- 陪伴商城运行时数据可能回退到镜像种子。

## 9. 启动 Web

数据库恢复和可用卷恢复完成后启动 Web：

```bash
cd "$TARGET"
docker compose --project-name niuren-local up -d --pull never web
docker compose --project-name niuren-local ps
docker compose --project-name niuren-local logs --tail=120 web
```

检查健康接口：

```bash
curl --fail --show-error http://127.0.0.1:3100/health
```

预期返回 HTTP 200，并包含：

```json
{
  "status": "ok"
}
```

返回 `503` 时按响应分类继续检查：

| 响应 | 检查 |
| --- | --- |
| `configuration: invalid` | 必填环境变量、随机密钥长度、数据库连接 |
| `database: migration-required` | 备份结构与当前镜像要求是否一致 |
| `database: unavailable` | 数据库健康状态和日志 |
| HTTP 连接失败 | 端口、容器状态、Web 启动日志 |

## 10. 验收范围

至少执行以下检查：

```bash
docker compose --project-name niuren-local ps
curl --fail http://127.0.0.1:3100/health
curl --fail -I http://127.0.0.1:3100/
find "$TARGET/public/audio" -maxdepth 1 -type f -name '*.mp3' | wc -l
```

数据库只做结构与计数检查：

```bash
docker compose --project-name niuren-local exec -T db psql \
  -v ON_ERROR_STOP=1 -U niuren -d niuren -c \
  "SELECT
     (SELECT count(*) FROM auth_users) AS users,
     (SELECT count(*) FROM niuren_notes) AS notes,
     (SELECT count(*) FROM event_ratings) AS event_ratings;"
```

如果备份版本不含某张表，查询会失败。先对照该备份的 `deploy/postgres/`，不要为了通过检查临时建表。

浏览器验收按 `TESTING.md` 的 L2 执行，只检查受影响入口：

1. 首页可加载，主要图片和字体无 404。
2. 至少一个音乐文件可播放。
3. 数据库驱动页面可读取数据。
4. 浏览器控制台没有新增运行时错误。
5. 容器重启后数据仍存在。

容器运行模式下保持 `AUTH_ENABLED=false` 时，不能验证邮箱登录、管理员后台和审核权限。不要把这些项目标记为通过。

如需验证真实登录，应使用开发模式配合 `AUTH_DEV_OTP`，或另建隔离的认证测试方案。生产镜像会强制要求 HTTPS 同源和腾讯 SES 配置，不能把固定开发验证码用于容器生产模式。

## 11. 保留服务与交付

验收通过后保持本地服务运行，不要停止容器。交付时报告：

- 使用的备份文件、日期、大小和 SHA-256。
- 新目录和 Compose 项目名。
- 实际镜像 ID 或标签。
- 恢复的数据库备份格式及校验结果。
- 已恢复和未恢复的命名卷。
- Web 端口和 HTTP 健康检查结果。
- 是否执行 Playwright；未执行时说明原因。
- 登录、后台、弹幕、KOOK、OSS 等未验证范围。

正常停止服务使用：

```bash
docker compose --project-name niuren-local stop
```

重新启动使用：

```bash
cd "$TARGET"
docker compose --project-name niuren-local up -d --pull never
```

需要彻底删除本地镜像环境时，先再次向用户确认。删除卷会丢失本地恢复的全部数据：

```bash
docker compose --project-name niuren-local down -v
```

除非用户明确要求删除，否则不得执行最后一条命令。

## 12. 常见失败

| 现象 | 原因 | 处理 |
| --- | --- | --- |
| `docker: command not found` | WSL 未接入 Docker | 安装 Docker Desktop 并启用 WSL Integration，先验证 `docker compose version` |
| Compose 报缺 `DANMU_*` | 基础 Compose 将其设为必填 | 使用真实本地配置，不编造值 |
| `pull access denied` | GHCR 包私有 | 仅在需要时登录 GHCR，不把 Token 写入命令历史或 `.env` |
| `pull_policy: always` 报拉取失败 | 使用本地构建镜像 | 添加 `--pull never` |
| 数据库恢复后表已存在 | 在初始化库上直接恢复 | 重建空 `niuren` 库后恢复 |
| 健康检查为 `migration-required` | 备份结构与镜像不匹配 | 对照该备份的镜像和迁移版本，先备份再决定是否升级 |
| 音乐 404 | 音频归档未解压或文件名不一致 | 检查 `public/audio/` 和内容清单 |
| 页面正常但登录失败 | 官方域名与本地 origin 不一致 | 记录为限制；不要关闭安全校验伪装通过 |
| 上传图片缺失 | 命名卷快照未恢复 | 恢复对应卷，或明确标记为不完整 |

## 13. 明确禁止

- 不覆盖 `/home/lx/niuren`。
- 不把本地 `.env` 提交到 Git。
- 不读取、打印或复制 `.deploy-target`。
- 不连接生产数据库。
- 不运行远程发布脚本。
- 不把明文数据库上传到外部服务。
- 不用 `docker compose down -v` 做故障排查。
- 不把健康接口通过等同于完整业务验收。
