# 小牛书上线通知邮件

2026-11-07 已按用户明确指令完成正式群发，并核对全部投递回执。

## 已确认内容

- 腾讯云 SES 模板：68868，名称“小牛书上线了”，审核状态 0（通过）。
- 主题：三千牛棚 | 小牛书正式上线啦！
- 模板没有变量；发送时 TemplateData 为 `{}`。
- 主按钮地址：`https://xns.niu123.net`。
- 已下载核对的正文：`docs/email-templates/community-launch.html`、`.txt`。内容来自腾讯云已审核模板，未修改正文。
- 单封试发在北京时间 2026-11-07 10:58:46 被 API 接受，SendStatus=0、DeliverStatus=1，收件人已确认收到。真实邮箱及回执只保存在忽略的私有文件中。

## 收件范围与只读预检

收件人来自主站 `auth_users`，包括所有邮箱已验证、未封禁、非空邮箱账号，无需参与竞猜或已登录社区。邮箱 trim 后按不区分大小写去重，每个地址选择按 ID 排序的第一个账号。发送前再次检查账号存在、未封禁、邮箱已验证且地址未变。

2026-11-07 11:01:39（北京时间）只读预检：

| 项目 | 数量 |
| --- | --- |
| 注册账号 | 1292 |
| 封禁 / 未验证账号 | 0 / 0 |
| 符合条件的账号 / 去重邮箱 | 1292 / 1292 |
| 已确认试发，正式群发排除 | 1 |
| 待发送 | 1291 |

这只是预检快照。正式发送前重做预检，并明确使用该次输出的名单摘要。名单改变时发送模式拒绝继续，需重新核对；不会自动扩大收件范围。

## 操作入口

- `scripts/send-community-launch-mail.mjs`：默认 `dry-run`，另有显式 `send`、`status`。
- `scripts/community-launch-mail-core.mjs`：活动常量、收件人 SQL、名单和模板摘要、试发回执验证。
- `scripts/tencent-ses.mjs`：复用原上海赛事已验证的 TC3 签名和 SES 请求，无 HTTP 自动重试。
- `scripts/build-community-launch-mail-runtime.mjs`：构建可通过现有生产 Web 容器 stdin 执行的独立脚本，不需要部署网站。

先准备私有 JSON 回执文件，字段为 `templateId`、`subject`、`recipient`、`MessageId`、`RequestId`、`acceptedAt`、`sendStatus`、`deliverStatus`。只能使用已经真实发送、确认递送的回执；不要编造回执。构建命令：

```bash
node scripts/build-community-launch-mail-runtime.mjs <private-confirmed-receipt.json>
node --check artifacts/community-launch-mail/runtime.mjs
```

输出包含测试收件地址，保留在 Git 忽略的 `artifacts/community-launch-mail/`，不要提交或公开。凭据始终由现有 Web 容器环境提供，不进入构建产物。

通过 `.deploy-target` 和既有 SSH 配置连接服务器，在 `/opt/niuren` 运行以下容器命令；将本机生成的 runtime 文件作为 SSH stdin 输入，不打印目标或凭据：

```bash
docker compose exec -T web node --input-type=module - dry-run
```

预检只读取腾讯云模板和数据库，不建表、不写任务、不发送邮件。它输出汇总、`rosterDigest` 和 `templateDigest`，不输出邮箱或昵称。模板正文必须与已确认版本完全一致。

正式发送使用同一个 runtime，显式切换为 `send`，并通过 Docker exec 的 `-e NIUREN_MAIL_ROSTER_DIGEST=<reviewed-rosterDigest>` 传入刚核对的名单摘要。脚本使用独立活动键 `community-launch-2026-v1`，不会改写上海赛事活动记录。

发送模式初始化既有 `032-mail-campaign-deliveries.sql`，在活动级 advisory lock 内导入试发为 accepted，并创建其余 pending 记录。每封单独调用 SES，间隔至少 250ms（最高约 4 封/秒），保留验证码发送余量。只领取 pending；accepted、failed、unknown 不自动重发。中断的 sending 转为 unknown，需人工核对。

账号变更或相同邮箱已处理时标记 skipped。网络超时或缺少 MessageId 按 unknown 记录并停止；明确拒绝按 failed 记录，仅无效/黑名单单个收件人错误允许继续。数据库在 SES 接受后写入失败时保留 sending，下次归为 unknown，不重新发送。

`status` 模式逐封查询 GetSendEmailStatus 并写入送达状态。API accepted 与实际递送分开记录；回执不能证明收件箱归类或客户端视觉效果。实际发送和送达汇总见下文。

## 正式发送结果

用户确认试发效果并明确要求开始发送后，2026-11-07 11:08:18（北京时间）重新执行只读预检。注册账号仍为 1292，收件名单摘要及模板摘要与此前确认版本完全一致。正式发送预检时间为 11:08:36，随后按 250ms 最小间隔执行发送。

| 项目 | 实际结果 |
| --- | --- |
| 本轮新发送，被 API 接受 | 1291 |
| 已确认试发，导入回执且未重发 | 1 |
| 活动 accepted 总数 | 1292 |
| failed / unknown / skipped | 0 / 0 / 0 |
| 剩余 pending / sending | 0 / 0 |
| SendStatus=0、DeliverStatus=1 | 1292 |
| 缺失投递回执 | 0 |

正式发送于北京时间 11:16:54 完成，用时约 8 分 18 秒；回执核对于 11:17:08 完成，用时约 7.5 秒。发送与回执核对进程均正常退出。回执核对通过官方 SDK 已声明的 GetSendEmailStatus 日期分页能力，每页最多 100 条；读取 14 页并严格按本活动 MessageId 和收件地址匹配，仅写回本活动的投递状态，不输出其他邮件或真实用户信息。本轮核对了 1291 封新发送邮件，全部递送成功；此前试发的成功回执已导入，总计 1292 位注册用户均有递送成功记录。没有执行第二轮发送。

私有发送日志 `artifacts/community-launch-mail/send-*.ndjson`、投递核对日志 `status-*.ndjson`、试发回执和本轮分页核对 runtime 均由 Git 忽略。原始发送和投递状态保存在生产 `mail_campaign_deliveries` 表内。

## 验证

```bash
npm test -- tests/community-launch-mail.test.mjs tests/shanghai-group-mail.test.mjs
node node_modules/eslint/bin/eslint.js scripts/tencent-ses.mjs scripts/community-launch-mail-core.mjs scripts/send-community-launch-mail.mjs scripts/build-community-launch-mail-runtime.mjs scripts/shanghai-group-mail-core.mjs scripts/build-shanghai-group-mail-runtime.mjs tests/community-launch-mail.test.mjs
```

12 项定向测试通过，使用隔离临时 PostgreSQL，覆盖模板审核/变更/变量、试发回执、名单摘要、注册用户筛选和邮箱去重、已试发去重、任务单次领取、中断不重发、发送前账号状态重检，以及原上海邮件计分与 SDK 签名一致性。ESLint 和两个活动 runtime 的语法检查通过。初次沙箱测试因 listen EPERM 未完成，按权限规则重跑后通过。

未运行 Playwright：没有修改页面交互，实际邮件已经用户试收确认。正式群发循环和批量投递结果已由上述授权发送及实际回执验证；定向测试本身不发送真实邮件或对生产执行有副作用的测试。
