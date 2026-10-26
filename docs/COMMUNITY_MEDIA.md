# 社区媒体：先本地，后 OSS

社区媒体独立于主站音乐/首页视频清单。此实现默认只写本地 Docker 卷；不会读取主站 `.env.media.local`，也不会自动上传 OSS。

## 稳定链接和本地存储

图片、视频统一返回 `/api/files/images/<随机文件名>` 或 `/api/files/videos/<随机文件名>`。`niuren_media` 表记录 key、大小、MIME、SHA-256、读取位置、经过验证的 OSS 位置，以及下线时间。帖子保存稳定入口，数据库不保存带签名 URL。

前端仍调用原来的上传接口；适配层在原路由加载前接管上传，并在原文件路由前处理读取。默认写入 `community-uploads:/app/uploads`，新文件名不复用。重建镜像不影响卷。图片默认最多 10 MiB，视频默认最多 30 MiB；应用检查文件头与声明类型，拒绝 SVG 和非 MP4 视频，磁盘预计可用空间低于 512 MiB 余量时拒绝新上传。这些检查不等于完整图片解码、视频时长检查、转码或内容审核。

本地读取支持 HEAD、条件请求与 Range，便于视频拖动播放。缓存最多 5 分钟。帖子删除或替换视频/封面时，原清理入口会将对应文件标为下线，新请求返回 404；物理文件保留，不在日常清理中删除。浏览器已有缓存、已签发 OSS 链接最多仍可在各自有效期内访问。保留文件计入磁盘占用，目前不自动清理或设置保留天数，需在明确保留周期后另行实施。

可在社区专用 `.env.local` 配置：

```dotenv
# 留空即使用社区同源相对路径。需要独立媒体域名时，先将其反代至同一社区服务。
COMMUNITY_MEDIA_PUBLIC_ORIGIN=
COMMUNITY_MEDIA_WRITE_STORAGE=local
COMMUNITY_IMAGE_MAX_BYTES=10485760
COMMUNITY_VIDEO_MAX_BYTES=31457280
COMMUNITY_MEDIA_RESERVE_BYTES=536870912
```

不要把媒体域名指向 OSS 根路径后直接切换 DNS：当前稳定路径由社区后端解析，OSS key 则含独立前缀。迁移后入口返回短时签名重定向，实际文件流量由用户直接向 OSS 获取。独立媒体域名的 TLS、反代和 CORS 策略需要部署验收，暂不配置也不影响同源使用。

前置上传解析器还设有图片 10 MiB、视频 30 MiB 的上限；上述字节配置可进一步收紧。扩大上限时需要同时调整 Compose 中 `IMAGE_MAX_SIZE` / `VIDEO_MAX_SIZE` 和 Nginx 限制。视频当前具备 MP4 上传与播放基础，未加入转码、时长控制或按用户每日配额，正式开放范围需结合审核能力确定。

## 初始化和已有文件入库

新空库在 Compose 启动时自动执行 `003-media.sql`。已存在的社区数据库不会再次执行 init 目录，因此更新镜像前需先应用建表脚本：

```bash
docker compose --env-file deploy/community/.env.local -f deploy/community/compose.yaml exec -T mysql sh -c 'MYSQL_PWD="$MYSQL_PASSWORD" exec mysql -u "$MYSQL_USER" "$MYSQL_DATABASE"' < deploy/community/media.sql
```

准备并构建新版本后，对现有 `uploads/images/`、`uploads/videos/` 执行一次入库：

```bash
docker compose --env-file deploy/community/.env.local -f deploy/community/compose.yaml run --rm --no-deps -T --entrypoint node backend niuren-media-cli.cjs index-local
```

此操作保留旧文件名和旧 URL，只补充媒体记录。应在维护时段、后端停止写入时运行。符号链接、不支持的格式、文件内容与扩展名不符、已记录文件被改写都会使操作失败；已成功入库的文件保留记录，修复问题后可重跑。未入库的旧文件不会从新路由自动公开，不能跳过此步骤。已有绝对第三方图床 URL 不在本地目录中，须另行梳理。

## 日常状态与校验

从仓库根目录执行，下例均不涉及主站媒体：

```bash
docker compose --env-file deploy/community/.env.local -f deploy/community/compose.yaml exec -T backend node niuren-media-cli.cjs status
docker compose --env-file deploy/community/.env.local -f deploy/community/compose.yaml exec -T backend node niuren-media-cli.cjs verify-local
docker compose --env-file deploy/community/.env.local -f deploy/community/compose.yaml exec -T backend node niuren-media-cli.cjs plan-oss
```

`status` 返回文件数量、已登记总字节、local/oss/已下线数量、磁盘可用空间和预留值；不是按月流量统计。`verify-local` 逐文件核对大小和 SHA-256，包括迁移后保留的副本。`plan-oss` 只列出尚在本地读取的有效文件，包含 key、大小、hash 和是否已有经过验证的远端副本；不连接云端、不改库。

默认新上传持续落本地，即使已有文件迁至 OSS。完成迁移演练并配置社区专用凭据后，可将 `COMMUNITY_MEDIA_WRITE_STORAGE=oss`，重建后端容器；新文件先写本地副本、复制并验证 OSS，验证完成才返回成功，后续通过稳定链接重定向到 OSS。云端失败时明确返回上传失败，不静默当作本地上传成功。保留的本地副本仍占用磁盘并受余量检查限制，空间释放需后续制定保留期和清理方案。

## 后续迁移到独立 OSS

迁移时创建社区专用私有 Bucket 和 RAM 身份，只授权对应前缀的 PutObject / GetObject，不授予删除权限，也不复用主站媒体凭据。在社区专用配置中填写：

```dotenv
COMMUNITY_MEDIA_OSS_BUCKET=<社区专用bucket>
COMMUNITY_MEDIA_OSS_REGION=oss-cn-hongkong
COMMUNITY_MEDIA_OSS_PREFIX=community
COMMUNITY_MEDIA_OSS_ACCESS_KEY_ID=<社区专用身份>
COMMUNITY_MEDIA_OSS_ACCESS_KEY_SECRET=<社区专用密钥>
# 使用临时凭据时另设 COMMUNITY_MEDIA_OSS_STS_TOKEN
```

这些配置只注入社区后端；不会进入前端或公开源码包。配置更新后重建后端容器使其生效。迁移按文件显式执行，下例的 key 替换为 `plan-oss` 输出：

```bash
# 1. 复制并完整下载校验；读取仍走本地。已有相同对象可重跑，不覆盖不同内容。
docker compose --env-file deploy/community/.env.local -f deploy/community/compose.yaml exec -T backend node niuren-media-cli.cjs copy-oss images/FILE.png

# 2. 再次验证 OSS 内容，然后仅切换这个文件；帖子 URL 不变。
docker compose --env-file deploy/community/.env.local -f deploy/community/compose.yaml exec -T backend node niuren-media-cli.cjs activate-oss images/FILE.png

# 3. 回退前核对本地副本完整性，再切回本地读取。
docker compose --env-file deploy/community/.env.local -f deploy/community/compose.yaml exec -T backend node niuren-media-cli.cjs rollback-local images/FILE.png
```

三个命令均支持多个显式 key，逐项处理，失败时停止，已完成的项不自动回滚，重新查看 status/plan 后可继续。无参数批量切换未实现，避免误改所有内容。OSS key 默认是 `community/<media_key>`；复制完成后数据库记录 Bucket、region、object key。更改配置与已有副本位置不一致时拒绝切换，防止读错资源。

切为 OSS 后，稳定入口返回不缓存的 307 和五分钟有效的 GET/HEAD 签名，用户浏览器直接读取私有 OSS。切换不会删除本地副本或云端对象；下线状态不会被回退命令清除。迁移成功后，保留原配置与本地备份，经过一段实际访问验证再制定清理方案。

## 一致性备份

```bash
./deploy/community/backup.sh
```

脚本短暂停止社区后端以暂停上传/删除，验证所有已登记本地副本，导出 MySQL，再打包上传卷，验证压缩包和 SHA-256 后生成完整备份目录；退出时恢复原本运行中的后端。备份失败会保留 `.incomplete-*` 供排查，不把它当成功备份。它不重启或停止主站。

默认输出 `.local/community/backups/<UTC时间>/`，可通过 `COMMUNITY_BACKUP_DIR` 指定位置。目录与文件仅当前用户可读，包含：

- `database.sql.gz`：社区数据库，含用户、会话及媒体位置记录。
- `uploads.tar.gz`：本地文件及迁移后保留的副本。
- `media-check.json`：本地副本校验结果。
- `SHA256SUMS`：备份文件校验和。

备份内容包含账号资料和会话，不能公开。另行复制到服务器外的位置，定期在隔离实例演练恢复；脚本不自动删除旧备份。恢复时先 `sha256sum -c SHA256SUMS`，再在隔离的空库/空上传卷中恢复两份归档，运行 `verify-local`，核对帖子媒体后再考虑切换。不要直接把未验证备份覆盖到生产卷。

可在维护时间安排系统定时任务，例如每天凌晨执行一次备份；当前仅交付脚本，没有替生产服务器安装 cron。备份期间不要同时运行迁移、入库或人工改文件。
