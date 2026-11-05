# 牛棚社区接入

品牌适配 V1 的维护入口、素材来源、残留分类、验证范围和后续主站接口契约见 [小牛书 V1 交付](COMMUNITY_BRAND_V1.md)，开始前的文件定位清单见 [品牌审计](COMMUNITY_BRAND_V1_AUDIT.md)。本轮改造只在本地准备，不代表已发布或开放主站入口。

社区独立部署 XiaoShiLiu，主站只增加“牛棚社区”跳转入口和登录桥接。已选域名 `xns.niu123.net`，通过运行时配置确定，不写死在主站。没有完整配置或尚未完成部署验收时不展示入口。

主站账号与社区管理权限的适配及私有授权配置见 [社区管理账号关联](COMMUNITY_ADMIN.md)。是否启用以已部署版本和私有清单为准，不能把普通主站登录等同于已经获得社区管理权。

## 生产发布

社区独立镜像由现有 GitHub Actions 在主站镜像之后构建，复用现有镜像仓库的拉取权限，标签分别为 `ghcr.io/wtfllix/niuren:community-backend-sha-xxxxxxx` 和 `community-frontend-sha-xxxxxxx`。正式运行使用 `deploy/community/compose.production.yaml`；开发构建仍使用 `compose.yaml`。

在已提交、干净的 main 发布工作区，使用现有 `.deploy-target`，按顺序执行：

```bash
# 生成独立数据库/JWT/管理员凭据并备份原配置；秘密只留在服务器忽略文件中。
node scripts/deploy-community.mjs prepare https://xns.niu123.net
# 原有主站发布流程：包括全部检查和媒体门禁，不跳过任何阶段。
./scripts/deploy-remote.sh
# 等待同 SHA 社区镜像，启动服务、初始化管理员、安装独立 HTTPS 站点并验收。
node scripts/deploy-community.mjs release https://xns.niu123.net
```

生产前置条件：子域名 DNS 已指向主站、现有源站证书覆盖子域名、主站邮箱登录已启用。社区发布不会自动删除镜像、上传文件或数据卷；拉取镜像后空间不足会停止。主站 API 代理由日常发布脚本安装精确社区路由，独立社区虚拟主机复用已有证书，经 `nginx -t` 后 reload。

社区管理权限的私有白名单保存在本机忽略文件 `.local/community/admin-access/community-admin.env`。`deploy-community.mjs release` 会先备份 VPS 原配置再同步白名单，并只从 `deploy/community/.env.local` 同步 IP 与机审功能配置，随后验证后端运行时开关、凭据是否存在和账号映射。管理员文件不存在时保留服务器现有配置，不会从历史管理身份自动恢复已撤权账号。详见 [社区管理账号关联](COMMUNITY_ADMIN.md)。

发布验收使用临时测试账号验证 SSO、重复登录身份一致、票据重放拒绝、图片上传/分段读取、待审内容隔离、后台审核与主站退出后社区会话失效；测试结束清理自己的账号与内容，不使用真实用户账号、不发送邮件。成功后才写入社区卷的 `.community-ready` 标记，主站状态接口验证该标记后显示入口。失败时入口保持隐藏，已有数据和镜像保留，更新失败可恢复上一社区标签。

首版视频投稿默认关闭；普通图文提交强制进入待审核，草稿与待审帖子只向作者开放。可选阿里云图文机审默认关闭，开启后仅在文本和全部图片均无风险时自动发布，疑似风险及检测失败继续人工审核，配置与验收见 [社区图文机审](COMMUNITY_MODERATION.md)。生产管理员凭据保存在 VPS `deploy/community/.env.local` 的 `COMMUNITY_ADMIN_USERNAME` / `COMMUNITY_ADMIN_PASSWORD`，不进入镜像、源码包或发布输出。既有管理员不会因重复部署被重置。

社区文明须知入口与首次确认规则见 [牛棚文明须知](COMMUNITY_CIVILITY.md)。完整正文位于 `/civility`，发布笔记页和“更多”菜单提供入口；确认状态按账号及须知版本保存。

更新已有社区前先备份当前数据库和上传卷。主站入口是否显示由私有 `COMMUNITY_ENTRY_VISIBLE` 控制，默认 `false`；部署验证服务可用后仍保持隐藏，只有明确设为 `true` 才开放导航入口。管理员授权不等于开放社区入口。

上游固定为 [ZTMYO/XiaoShiLiu](https://github.com/ZTMYO/XiaoShiLiu) 的 `2a499ffe55ffa5a40bb102c14681fa96199300df`。构建脚本校验下载包 SHA-256，在 `.local/community/source/` 生成适配后的源码，原仓库不混入主站源码或依赖。社区前端保留原作者与许可证，并提供 `/source.tar.gz` 下载该版本的社区源码及适配代码。

社区推荐频道的小内容池混排、近期阅读降权和稳定分页见 [推荐信息流](COMMUNITY_RECOMMENDATION.md)。

## 登录流程

1. 主站导航 → `/community`；未登录时复用主站邮箱登录弹窗，成功后继续进入社区。
2. 社区 `/api/niuren/start` 创建 5 分钟、HttpOnly 的浏览器 state，跳回主站 `/api/community/authorize`。
3. 主站验证现有会话，签发 60 秒有效、限定社区 audience 的票据，返回固定的社区回调地址。不接受用户指定回调。
4. 社区校验签名、issuer、audience、时间和浏览器 state，并向主站核对会话仍有效。在同一个 MySQL 事务中消费唯一 JTI、按主站不可变 ID 建立/查找用户映射、创建社区会话。
5. 一次性 HttpOnly 引导 Cookie 将社区 token 交给原 Vue 用户 store。主站 Cookie、邮箱、密码不复制到社区。
6. 每次社区认证接口调用都向主站后端核对原会话。主站退出、会话到期、封禁或删除账号后，社区认证失效；主站不可达时拒绝认证操作，公开内容仍可匿名读取。主站退出不会主动清除已打开社区页面的显示资料，下一次认证请求会拒绝。

映射按主站 ID 建立，不按邮箱或昵称合并。已有社区昵称、头像、关注关系和内容保留；只在首次进入时初始化昵称，之后社区资料独立编辑。社区退出仅退出社区；重新进入时仍可用有效主站会话登录。社区管理员仍使用独立后台账号，不把主站普通用户提升为管理员。

### 首次进入时完善资料

`deploy/community/ProfileSetup.vue` 在社区用户资料就绪后弹出简短设置，预填当前社区昵称（首次创建时来自主站），支持选择头像、保存并进入或稍后设置。说明明确社区头像、昵称独立使用，不修改主站。头像复用社区图片上传接口，保存复用个人资料接口，之后仍可从个人资料页修改。

`/api/niuren/profile-setup` 的 GET/POST 使用同一社区会话校验，只读取或完成当前账号的设置；`bridge.sql` 中 `niuren_profile_setup` 持久记录保存或跳过，刷新、再次登录、换浏览器均不重复弹出。现有账号升级后尚无记录，会在下次访问时获得一次设置机会。管理员页面和游客不弹出。上传、资料保存或完成记录失败时保留弹窗并允许重试；读取状态失败不阻断浏览。

本地验收：`npm run community:prepare` 后，在生成的 `.local/community/source/vue3-project` 执行 `npm ci`，再从仓库根运行 `node scripts/check-community-profile-ui.mjs`。浏览器验收使用本地隔离页面和模拟接口，不访问生产账号；正式部署的 `smoke.py` 另外检查真实登录、头像资料保存和跨会话完成状态。

## 配置与首次启动

主站 `.env` 增加以下两项，`AUTH_ENABLED=true` 与现有 `BETTER_AUTH_URL` 保持现有正确配置：

```dotenv
COMMUNITY_URL=https://xns.niu123.net
COMMUNITY_SSO_SECRET=<独立随机密钥，至少32字符>
```

在 `deploy/community/.env.local` 创建社区专用配置；该文件受 `.env*` 忽略规则保护，准备脚本不会把它打包进源码。为密钥文件设置 `chmod 600`。

```dotenv
NIUREN_SITE_URL=https://niu123.net
COMMUNITY_URL=https://xns.niu123.net
COMMUNITY_PORT=3080
COMMUNITY_SSO_SECRET=<与主站相同的专用随机密钥>
JWT_SECRET=<另一个随机密钥，至少32字符>
MYSQL_ROOT_PASSWORD=<数据库root随机密码>
DB_PASSWORD=<社区数据库用户随机密码>
```

可用 `openssl rand -hex 32` 生成随机值；不要复用主站 `BETTER_AUTH_SECRET`，社区 JWT 和 SSO 也使用不同密钥。

在将要构建社区的机器上，从主站仓库根目录执行：

```bash
npm run community:prepare
docker compose --env-file deploy/community/.env.local -f deploy/community/compose.yaml build
docker compose --env-file deploy/community/.env.local -f deploy/community/compose.yaml up -d
```

准备脚本也支持 `-- --archive /path/to/archive.tar.gz` 使用已下载的同版本归档，同样强制校验哈希。重跑只替换带生成标记的 `.local/community/source/`，不操作数据库和上传卷。勿在生成目录手工保存配置或修改代码；维护源文件位于 `deploy/community/`。

该 Compose 是独立项目 `niuren-community`，不覆盖主站 Compose、PostgreSQL 或原发布脚本。MySQL 和后端均不对宿主机开放端口，前端仅绑定 `127.0.0.1:3080`。默认持久卷为 `niuren-community_community-db`、`niuren-community_community-uploads`。首次空库执行原版表结构、桥接表和日常/游戏/直播分类种子，不导入上游演示用户或帖子。

准备脚本移除了上游默认 `admin/123456` 管理员。生产发布脚本自动创建独立强密码管理员，重复部署不重置已有账号；手工开发部署可通过容器内 MySQL 交互会话自行创建，上游当前使用 `SHA2(password, 256)` 格式。不要在 shell 参数或聊天中粘贴真实密码。管理员用于原版 `/admin/login`。此接入不适用于直接挂载已有 XiaoShiLiu 数据卷；已有实例需另行核对并执行桥接迁移和默认管理员清理。

社区用户上传默认留在独立本地持久卷，URL 经社区 `/api/files/*` 提供，`niuren_media` 记录大小、类型、hash 与 local/oss 位置。后续可复制、验证并逐文件切换到 OSS，旧链接不变。图片上限 10 MiB、MP4 视频上限 30 MiB，默认预留 512 MiB 磁盘空间。备份、旧文件入库与迁移命令见 [社区媒体维护](COMMUNITY_MEDIA.md)。不会接触主站音视频清单、OSS 凭据或媒体同步流程。

## 域名与上线

为选定子域名配置 DNS 和 TLS；可参考 `deploy/community/nginx-site.conf.example` 增加独立 HTTPS 虚拟主机，证书路径使用实际已有配置。原主站虚拟主机与路径不变。

外层 Nginx 覆盖 `X-Forwarded-For` 为经过可信 real-IP 配置解析后的客户端地址；容器前端传递该地址，社区 Express 只信任一个前置代理。不要直接向公网暴露容器前端。回调路径在两层 Nginx 都关闭访问日志；CDN 同样对 `/api/niuren/*`、主站 `/api/community/*` 禁用缓存，并避免记录票据查询参数。

主站的发布仍严格遵循 `DEPLOYMENT.md` 的“0. 日常快速发布”：先提交，再运行 `./scripts/deploy-remote.sh`，不跳过媒体发布门禁。社区是新增独立服务，不会由主站日常发布脚本自动创建；先完成社区构建、域名、管理员和持久卷配置，最后配置主站入口并按正常流程发布。

验收顺序：未登录从主站入口完成邮箱登录 → 社区当前用户与主站一致 → 重复进入没有重复用户 → 发帖、评论与后台审核 → 社区单独退出 → 主站退出后旧社区 token 访问 `/api/auth/me` 返回 401 → 主站封禁后同样返回 401 → 检查 `/source.tar.gz` 可下载且不含实际凭据。

当前本地自动检查覆盖主站票据签发/会话接口、社区 state、重放回滚、身份映射和失效处理；Vue 生产构建也可独立运行。容器、真实 MySQL 事务并发、真实跨域 Cookie、DNS/TLS 和线上审核属于部署验收，不能用 mock 测试替代。

## 更新与回滚

更新上游时同时修改固定提交与归档哈希，重新准备源码、运行主站测试与社区前端构建，再构建新社区镜像。补丁锚点不匹配会中止准备，不静默跳过认证适配。每次正式发布给社区镜像增加不可变版本标签，记录当前/上一版镜像 ID，并备份数据库与上传卷；默认本地 Compose build 标签只用于首次部署演练。

回退入口时清空主站 `COMMUNITY_URL` 即可在运行时隐藏入口；社区数据和主站账号保留。关闭社区服务使用 `docker compose ... stop`，不要加 `down -v`，避免删除持久卷。SSO 密钥更换必须同时更新两端；旧社区会话会因无法向主站验证而失效，需要重新进入登录。
