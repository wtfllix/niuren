# 社区图文机审

社区使用阿里云国际站内容安全增强版的香港接入点。`TextModerationPlus` 审核标题、正文、标签、图片描述；`ImageModeration` 逐张审核配图。仅当每项 `RiskLevel=none` 时允许自动发布；`low`、`medium`、`high`、未知结果及接口故障均保留待审，不自动拒绝。人工通过和机审共用带事务的发布逻辑，更新审核记录并发送去重的 @ 通知。

服务默认关闭。关闭时普通投稿继续强制待审，后台人工审核可照常使用。机审只处理开启后由普通投稿接口完整保存的新提交与修改；不会自动扫描、放行历史待审内容、管理员创建的内容或举报/巡检转回待审的内容。

启用后，社区“关于”页会明确说明标题、正文、标签和配图地址可能提交给受配置的内容安全服务；不要移除该披露。检测结果仅用于发布决策和人工审核，不把提供商原始响应或凭据写入审核任务。

## 开通与私有配置

在阿里云**国际站**开通文本与图片审核增强版，确认香港地域下可调用以下服务。创建专用 RAM 身份并授权审核 API；不要复用 OSS 或主站凭据。真实密钥只写入服务器忽略文件 `deploy/community/.env.local`，不要发送到聊天、提交 Git 或填写前端配置。

```dotenv
COMMUNITY_MODERATION_ENABLED=true
COMMUNITY_MODERATION_AUTO_PUBLISH=true
COMMUNITY_MODERATION_REGION=cn-hongkong
COMMUNITY_MODERATION_ENDPOINT=green-cip.cn-hongkong.aliyuncs.com
COMMUNITY_MODERATION_TEXT_SERVICE=ugc_moderation_byllm_global
COMMUNITY_MODERATION_IMAGE_SERVICE=postImageCheckByVL_global
COMMUNITY_MODERATION_ACCESS_KEY_ID=<专用RAM AccessKey ID>
COMMUNITY_MODERATION_ACCESS_KEY_SECRET=<专用RAM AccessKey Secret>
# 仅临时凭据需要；过期需及时更新。
COMMUNITY_MODERATION_SECURITY_TOKEN=
COMMUNITY_MODERATION_POLICY_VERSION=1
```

`COMMUNITY_MODERATION_AUTO_PUBLISH=false` 可用于试运行：正常调用并显示机审建议，但全部仍由人工发布。启用却缺少凭据时后端启动会明确失败，不能静默跳过。开通后先在控制台用社区的游戏截图、梗图、聊天语境验证检测规则，再开启自动发布。

官方资料（核对日期 2026-10-28）：[文本服务与香港地域说明](https://www.alibabacloud.com/help/en/content-moderation/latest/text-moderation-by-llm)、[图片 API](https://www.alibabacloud.com/help/zh/content-moderation/latest/image-review-enhanced-api)、[RPC 调用示例](https://www.alibabacloud.com/help/zh/content-moderation/latest/image-review-enhanced-sdk)。香港文本接入点当前由新加坡节点执行模型推理，结果、数据及日志在香港处理。费用按账号开通的服务和实际调用量计费。

## 任务与人工审核

- `moderation.sql` 新建 `niuren_moderation_jobs`，每次提交保存独立版本、内容与审核策略哈希、任务状态、尝试次数、检测标签和请求 ID；不保存原始 API 请求、凭据或完整提供商错误。历史任务保留，删除笔记时随外键删除。
- 普通新建/修改笔记改为事务写入，媒体、标签和机审任务一并提交；保存草稿使旧任务失效。后台每 5 秒串行领取一个任务，数据库租约支持进程重启恢复及多实例抢占。API 超时 15 秒，最多尝试 3 次；失败退避重试，成功的分项复用，最终失败仍留给人工。
- 发布前重新锁定并核对完整内容、媒体登记信息、任务租约和策略版本。作者重新提交、管理员接手修改/拒绝、删除笔记、另一个审核人先行处理均不能由旧机审结果再次放行。
- 后台“笔记审核”增加“图文机审”一列，显示等待、处理、重试、转人工及风险标签，可手动刷新。已有本地词库提示改为“未命中本地词库”，避免将其误认为机审通过。
- 当前版本已通过人工或机审后，本地敏感词巡检不反复打回该版本；修改内容会使旧结论失效。评论审核仍沿用现有规则。
- 在云控制台修改风险标签或阈值后，递增 `COMMUNITY_MODERATION_POLICY_VERSION` 并重建后端。旧策略任务保留人工，不会按旧结果自动发布。

图片只接受社区自身或已配置媒体域名的已登记稳定链接，通过现有 `/api/files/images/*` 提供给阿里云读取，不修改上传与交付方式。检测前校验保留的本地文件大小、hash、格式及是否下线。公网访问、防盗链或 CDN 导致阿里云无法拉图时，笔记保留待审。

GIF、检测到动画标记的 WebP/APNG、外部图片、未登记/缺失/已变化的文件、正文内嵌媒体、视频投稿均留给人工，避免单帧审核遗漏内容。每篇最多自动处理 20 张图、16 段文字；长文本按最多 1800 字符、200 字符重叠分段，所有分段通过才放行，超限转人工。接口重试、长文分段和多图会增加计费调用次数。

## 发布与验收

按 `DEPLOYMENT.md` 和 `docs/COMMUNITY.md` 的正式流程发布，不跳过主站媒体门禁。准备脚本会将适配代码和说明打入对应源码包；社区发布脚本会对已有库执行幂等 `moderation.sql`，新库也通过 Compose 初始化。

机审开关、服务名和专用凭据只保存在本机与 VPS 的忽略文件 `deploy/community/.env.local`，文件权限必须为 `0600` 或更严格。社区 `release` 只同步 `IP_LOCATION_*` 和 `COMMUNITY_MODERATION_*` 功能字段，不会同步数据库、SSO 或 OSS 等基础设施密钥；同步前保留 VPS 原配置，新容器启动后校验机审开关及凭据已加载。未在本地私有文件写入这些字段时，保留 VPS 当前配置。

本地准备：`npm run community:prepare -- --archive /path/to/pinned-upstream.tar.gz`。本地逻辑回归：`npm test -- tests/community-moderation.test.mjs`。安装生成的社区前端依赖后可运行 `node scripts/check-community-moderation-ui.mjs`，覆盖机审状态、风险标签、失败重试提示与手机溢出。正式开启前还需使用已开通账号进行真实 API 与 MySQL 事务/租约验收，验证正常图文自动公开、任一图/文疑似风险保持私有、服务失败重试、编辑期间旧结果失效以及人工接管。没有开通账号时本地模拟测试不能替代真实调用验收。

停用自动发布可设 `COMMUNITY_MODERATION_AUTO_PUBLISH=false`，完全停用机审可设 `COMMUNITY_MODERATION_ENABLED=false`，并重建后端。待审内容和机审历史保留，不执行批量公开或删除。
