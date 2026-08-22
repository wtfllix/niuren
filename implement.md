# 牛人探花 V1.0 基线与后续规划

## 项目目标

围绕虎牙主播 KarsaJ（牛人）与女性嘉宾的公开互动资料，建立一条“首页时间轴 → 人物档案 → Bilibili 原视频”的内容导览路径。第一阶段保持纯内容型网站，只上线访问统计；匿名五星评分在第二阶段实现。

## V1.0 页面与交互

- `/`：站点标题、直播弹幕墙和按首次出现时间排序的 S 形人物时间轴。
- 桌面端沿响应式 SVG 曲线放置较大的拍立得合照卡；卡片显示人物姓名和日期。
- 路线随滚动逐渐绘制，人物卡进入视口时显现；支持减少动态效果设置。
- 手机端改为单列竖直时间线，避免合照过小或互相遮挡。
- 点击时间轴节点后在当前页面打开人物弹窗，左侧展示资料，右侧展示经典视频。
- `/people`：全部人物网格，支持姓名、别名和标签搜索。
- `/people/[slug]`：人物档案、资料来源和 Bilibili 视频列表。
- 视频直接打开经过域名校验的 Bilibili 地址，不经过站内跳转统计。
- 全站右下角提供随机音乐播放器，支持播放、暂停、随机切歌和音量调整。
- `/ranking`：使用现有嘉宾数据制作“夯、顶级、人上人、NPC、拉完了”个人榜单，结果仅保存在访客浏览器。
- 嘉宾弹窗提供匿名五星评分，`/stats` 汇总平均星级、评分人数和五档分布。
- `/manage` 与 `/manage/music` 仅在本机开发环境提供内容维护，不构成线上后台。

## 内容模型

- 内容保存在 `content/people.json`，图片保存在 `public/images/people/<slug>/`。
- 人物和视频都使用不可变 `id`；`slug` 只负责可读 URL。
- 人物字段：`id`、`slug`、`name`、`aliases`、`summary`、`firstSeen`、`tags`、`timelinePhoto`、可选 `coverImage`、`socialLinks`、`sources`、`videos`。
- 视频字段：`id`、`title`、`date`、`description`、`bilibiliUrl`、可选 `sourceLabel` 与 `coverImage`。
- 音乐配置保存在 `content/music.json`，网页使用的音频保存在 `public/audio/`。
- 构建时校验 ID、slug、日期、图片路径和 Bilibili 域名；错误数据阻止发布。
- 只收录公开节目和公开视频，不发布联系方式、住址等个人敏感信息。

## 统计、SEO 与性能

- V1.0 使用 Cloudflare 隐私友好访问统计，查看流量、来源、设备和热门页面。
- 不建立访客数据库，不记录搜索关键词，暂不统计 Bilibili 链接点击。
- 各页面生成独立 metadata、canonical、Open Graph、结构化数据、sitemap 和 robots。
- 人物页在构建阶段预生成；搜索完全在浏览器执行。
- Cloudflare 缓存页面、人物图片和 Next.js 静态资源；人物图片按需加载。
- 图片预先压缩为适合网页的尺寸，避免高峰期处理大图。

## 安全与部署

- 使用 Next.js standalone 多阶段镜像和 Docker Compose，宿主机 Nginx 反代到仅绑定 `127.0.0.1` 的应用端口。
- Cloudflare 开启代理；源站 Web 端口仅接受 Cloudflare 出口 IP，避免绕过 CDN。
- 使用严格 HTTPS、DDoS 防护、机器人挑战和异常流量限频。
- Nginx 校验 Cloudflare 来源并恢复真实访客 IP，再限制连接数、请求频率、请求体和超时。
- 添加 CSP、HSTS、防 iframe、MIME 嗅探保护、Referrer Policy 和 Permissions Policy。
- Docker 容器使用非 root 用户、只读文件系统、最小权限和资源限制。
- 密钥通过 VPS secrets 注入，不进入 Git 或镜像。
- CI 执行依赖安装、代码检查、类型检查、测试和生产构建；依赖审计与镜像扫描作为部署流水线的后续增强项。

## 匿名五星评分

- 引入 PostgreSQL，评分结果不写入 JSON 或容器文件系统。
- 人物弹窗显示 1–5 星、平均分和评分人数，统计页显示完整分布。
- 匿名访客使用签名的 HttpOnly、Secure、SameSite 设备 Cookie。
- 同一设备对同一人物只保留一条评分，再次提交视为修改。
- 写接口：`PUT /api/v1/people/{id}/rating`，接收 `score: 1..5` 和 Turnstile 验证结果。
- 读接口：`GET /api/v1/people/{id}/rating`，返回平均分、人数和星级分布。
- 写请求执行 Origin 校验、IP 限频和设备限频；不永久保存原始 IP。出现异常流量时再启用 Cloudflare Turnstile 挑战。
- `person_id + anonymous_device_id` 建立唯一约束，评分与聚合在同一事务更新。
- 功能通过环境变量控制，可灰度启用或紧急关闭。

## 验收标准

- 时间轴顺序、搜索、人物详情、Bilibili 外链、404 和移动端布局正确。
- 永久 ID 唯一，不随人物名称或 slug 修改。
- 无效日期、缺图和伪造 Bilibili URL 会阻止构建。
- Cloudflare 统计工作正常且不采集搜索词。
- 缓存、懒加载和并发访问稳定，无持续 5xx 或容器资源异常。
- XSS、超长参数、非法方法、iframe 嵌套和源站直连受到限制。
- lint、TypeScript、测试和生产构建通过后才能发布；CI 中继续执行镜像与依赖检查。

## 默认约定

- 首版使用简体中文，日期按中国时区展示。
- 同一嘉宾只有一个人物档案，但可关联多个节目和视频。
- 时间轴按 `firstSeen` 排序；日期相同时按 JSON 录入顺序排列。
- 图片经过授权后存入项目，不热链虎牙或 Bilibili 图片。
- Cloudflare 是唯一公网入口；第一阶段使用单台美国 VPS。
- 五星评分只针对人物；如未来要求严格“一人一票”，需另行规划账号或身份验证。
