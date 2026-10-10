# 上海冠军赛小组赛结果邮件

本次通知使用现有账号、竞猜和计分数据。单封真实测试及批量发送均已完成，腾讯云确认全部递送成功。

## 数据核对

2026-10-07 16:28:48（北京时间）对生产数据库执行只读事务，仅输出汇总，不导出用户名或邮箱。

| 项目 | 结果 |
| --- | --- |
| 小组赛赛果 | 4 / 4 个小组齐备 |
| 淘汰赛席位 | 8 / 8 个齐备 |
| 小组赛参与者，按 user_id 去重 | 366 人 |
| 可通知账号，邮箱已验证且未封禁 | 366 人 |
| 仅填写部分小组 | 2 人，仍按已保存预测计分 |
| 缺失积分缓存 / 缓存与赛果重算不一致 | 0 / 0 |
| 尚未保存淘汰赛预测 | 341 人 |
| 保存了完整 14 场淘汰赛预测 | 25 人 |
| 保存了部分淘汰赛预测 | 0 人 |
| 淘汰赛计分赛果 | 0，当前累计分等于小组赛分 |
| 淘汰赛预测窗口 | 开放，截止北京时间 2026-10-08 23:59 |

各组页面显示 365 人，去重后实际是 366 人，因为两位用户只填写了部分小组。赛事总参与数包含只参与淘汰赛的人，不能直接作为这份小组赛结果邮件的收件人数。上述人数为核对时的快照，发信前应重新读取。

| 小组赛得分 | 人数 |
| --- | --- |
| 1 | 1 |
| 2 | 9 |
| 3 | 21 |
| 4 | 36 |
| 5 | 58 |
| 6 | 99 |
| 7 | 82 |
| 8 | 44 |
| 9 | 13 |
| 10 | 2 |
| 11 | 1 |

363 人还未达到银币 10 分门槛，3 人已达到银币积分门槛，继续以金币 18 分为进度目标。铜币参与即得，银币及以上需等最终赛果齐备再发放；钻石币还要求猜中冠军。不能根据 user_event_scores.coin_tier 就写成“银币已解锁”。

## 收件人和数据来源

收件人通过 group_predictions 关联 auth_users，按用户去重；包括不满四组的参与者，排除封禁、未验证或空邮箱账号。姓名为空时使用“小牛崽”。邮箱只作为 API 收件地址，不放进模板或预览日志。

```sql
SELECT u.id, u.name, u.email, s.group_score, s.total_score
FROM auth_users u
LEFT JOIN user_event_scores s
  ON s.user_id = u.id AND s.tournament_id = 'champions-shanghai-2026'
WHERE NOT u.banned
  AND u."emailVerified"
  AND NULLIF(BTRIM(u.email), '') IS NOT NULL
  AND EXISTS (
    SELECT 1 FROM group_predictions p
    WHERE p.user_id = u.id AND p.tournament_id = 'champions-shanghai-2026'
  );
```

group_score 和 total_score 对应网站已有计分结果。发信前用原始 group_predictions 与 group_results 重算核对，采用 lib/prediction-scoring.ts 中的 calculateGroupPredictionScore，避免实现另一套业务规则。如果缓存缺失或不一致，先通过现有 recalculateEventScores 维护计分，再生成通知快照；检查阶段只读，不调用会写库的 getMyEventScore。

淘汰赛预测读取 playoff_match_predictions，结合当前八个席位调用 validateCompleteBracket 判断完整性；不能用旧的 knockout_predictions 代替新页面的 14 场预测状态，也不能只凭行数判定有效提交。计分仍由网站已有的 knockout_predictions 和 knockout_results 维护。

发送这份模板时，赛事必须为 published、四个小组赛果齐备、八个席位齐备，且 readStageWindows 返回 quarterfinal.canModify=true。逐批重新检查窗口，过期即停止；截止后应另用结果通知文案，不能继续发送“参与预测”。

## 模板和服务端变量

- HTML：docs/email-templates/shanghai-group-results.html，可上传腾讯云作为独立竞猜通知模板。
- 纯文本：docs/email-templates/shanghai-group-results.txt，供相应模板配置使用。
- 邮件主题通过 SendEmail.Subject 设置为“三千牛棚 | 快来参加淘汰赛竞猜！”。
- 用户提供的独立通知模板 ID 为 62782，配置项为 TENCENT_SES_SHANGHAI_GROUP_TEMPLATE_ID；.env.example 和 Compose 已配置此值，现有 TENCENT_SES_TEMPLATE_ID 用于验证码。单封测试和批量发送前均通过 GetEmailTemplate 确认审核通过，13 个变量匹配。

| 变量 | 来源 / 规则 |
| --- | --- |
| username | auth_users.name，trim 后为空则使用“小牛崽”；按 HTML 文本转义 |
| group_score | user_event_scores.group_score，整数 0–12 |
| total_score | user_event_scores.total_score，当前为小组赛分；与本次通知快照一致 |
| target_score | 当前通知阶段 total_score < 10 时取 10，否则取 18 |
| coin_target_name | 分别为“上海冠军赛银币”或“上海冠军赛金币” |
| progress_percent | Math.min(100, Math.max(0, Math.floor(total_score / target_score * 100))) |
| progress_remaining_percent | 100 - progress_percent；两个值只传数字，不带 % |
| coin_progress_text | 低于 10 分：“距离银币积分门槛还差 X 分”；达到 10 分：“已达到银币积分门槛，距离金币还差 X 分” |
| playoff_deadline | prediction_stages 的 quarterfinal.prediction_lock_at，使用 Asia/Shanghai 格式化，如“2026 年 10 月 8 日 23:59” |
| playoff_heading | 未提交：“淘汰赛预测现已开启”；已完整提交：“淘汰赛预测已提交”；部分填写：“继续完成淘汰赛预测” |
| playoff_description | 未提交：“预测谁能走到最后”；已提交：“截止前仍可检查和修改你的预测”；部分填写：“完成整张对阵表，保存你的预测” |
| playoff_button_text | 未提交：“参与淘汰赛预测”；已提交：“查看我的淘汰赛预测”；部分填写：“继续填写淘汰赛预测” |
| preheader | “小组赛竞猜结果出炉！查看你的硬币进度，淘汰赛预测开放中。” |

所有变量值使用字符串，通过 JSON.stringify 生成 TemplateData。文字按文本转义（如 &、<、>），避免把用户名当成 HTML；不要向变量传入 HTML 片段。链接固定为正式站点三个页面，无登录令牌，用户点击后通过正常邮箱登录查看本人结果。

当前 6 分且未填写淘汰赛预测的示例：

```json
{
  "username": "小牛崽",
  "group_score": "6",
  "total_score": "6",
  "target_score": "10",
  "coin_target_name": "上海冠军赛银币",
  "progress_percent": "60",
  "progress_remaining_percent": "40",
  "coin_progress_text": "距离银币积分门槛还差 4 分",
  "playoff_deadline": "2026 年 10 月 8 日 23:59",
  "playoff_heading": "淘汰赛预测现已开启",
  "playoff_description": "预测谁能走到最后",
  "playoff_button_text": "参与淘汰赛预测",
  "preheader": "小组赛竞猜结果出炉！查看你的硬币进度，淘汰赛预测开放中。"
}
```

## 批量任务实现

准备流程为：读取当前窗口和赛果 → 审核积分及收件人 → 生成每人的不可变数据快照 → 使用已审核的通知模板试发 → 分批发送 → 保存腾讯云 MessageId 和发送状态。

`scripts/send-shanghai-group-mail.mjs` 提供 dry-run（默认）、send 和 status 三种模式；`scripts/shanghai-group-mail-core.mjs` 填充变量并复用现有计分与对阵表校验。`scripts/build-shanghai-group-mail-runtime.mjs` 将依赖编译为可传入现有 Web 容器 stdin 的脚本，不把凭证放入生成文件，也不需要重新部署网站。该通知任务固定使用已核对的模板 62782。

发送模式自动初始化 `deploy/postgres/032-mail-campaign-deliveries.sql` 定义的持久化任务表，以 campaign_key + user_id 为唯一键，活动键为 shanghai-2026-group-results-v1。任务包含 pending、sending、accepted、failed、unknown、skipped 状态，以及模板 ID、不可变变量快照、MessageId 和尝试时间。使用活动级数据库锁防止并发进程发送同一个任务；重复插入不会覆盖已存在的状态或回执。

启动时把上次中断遗留的 sending 标记为 unknown，保留人工核对所需信息。队列只领取 pending，不自动重发 accepted、failed 或 unknown。网络超时等结果不明的错误会立即停止；API 明确拒绝的错误记录为 failed，只有单个收件地址被拉黑或无效时继续处理其他人。发送前再次检查账号是否封禁、邮箱及参与状态是否改变，变更则标记 skipped。

每人单独调用 SendEmail，Destination 只有该用户邮箱；两次调用间至少间隔 200ms，最高 5 封/秒，给共用账号的验证码接口保留余量。accepted 表示 API 接受，不代表送达；status 模式逐封通过 GetSendEmailStatus 查询并记录投递状态。每封发送前重新核对开放窗口、截止时间和小组赛果版本；发生变化即停止。

2026-10-07 16:58 的实际发送快照中，366 人符合条件，338 人采用参与预测文案，28 人采用查看已提交预测文案。已有单封测试回执导入 accepted 状态，本次发送剩余 365 人。发送脚本不输出收件邮箱、昵称或模板正文；任务数据只保存在服务器数据库中。

7 项专项测试通过，验证银币/金币目标、中文文本转义、北京时间、完整/部分预测、过期窗口、签名与官方 SDK 一致，以及真实临时 PostgreSQL 中的回执去重和中断后不重发；相关脚本 ESLint 和项目类型检查通过。

本次发送结果：新增 365 封被 API 接受，failed / unknown / skipped 均为 0；此前测试账号的 1 封已导入任务记录，没有再次发送。随后逐封查询 366 个 MessageId，全部返回 SendStatus=0、DeliverStatus=1。包含此前测试在内，366 位参与者均已有成功递送记录；任务表没有待发送或结果不明的记录。

## 排版和验证

模板保留原稿绿色页头、积分卡、淘汰赛主按钮和地图次入口，调整如下：

- Outlook 条件容器提供 560px 固定宽度，现代客户端保持流式宽度。
- 主内容左右内边距从 32px 减至 22px；卡片使用 18px，改善窄屏显示。
- 取消 div/table 的 margin-top，改用 td padding 和表格空白行。
- 按钮用链接自身的实色边框提供点击区域，不依赖链接 padding。
- 进度条改为两个无文本单元格，分别填充已完成和剩余百分比。
- 为预览文本补 mso-hide，增加对 Outlook DPI 的设置。
- 增加小组赛得分、结果入口、动态截止时间和收信原因，目标硬币名称与网站一致。
- 使用完整 HTTPS 链接。圆角在不支持的客户端允许显示为直角。

本地 Chromium 已检查 320px、375px、600px 三种宽度下的普通内容、0% / 100% 进度、金币目标及长用户名，共 15 个组合，无横向溢出或变量残留，进度条边界正确。预览使用额外加载的中文字体，邮件本身仍使用收件人系统字体。示例预览保存在被 Git 忽略的 artifacts/shanghai-group-mail/，不含真实用户数据。

本地浏览器检查不能替代 QQ、网易、Gmail 和经典 Outlook 的真实试发。腾讯云审核通过后，还需验证多个变量以及 width/style 中变量的实际替换结果。

## 单封真实测试

2026-10-07 16:47:48（北京时间），按用户明确指定的邮箱发送一封，使用账号实际小组赛 3 分、银币目标 10 分、进度 30% 和未填写淘汰赛预测文案。发送前在只读事务中核对账号、赛果、开放窗口和积分，并复用现有计分与对阵表校验函数。测试没有修改竞猜数据，也没有群发。

生产镜像内 SDK 已被打包，单次运维脚本通过腾讯云 TC3 签名 API 发信；签名计算已用测试凭证与仓库安装的官方 SDK 比对一致。SendEmail 返回 MessageId，随后 GetSendEmailStatus 返回 SendStatus=0、DeliverStatus=1，确认递送成功；此状态不能确认收件箱归类或最终视觉效果。

完整回执保存在被 Git 忽略的 artifacts/shanghai-group-mail/test-send-62782.receipt.json 和 test-send-62782.delivery.json，不把真实测试邮箱写入公开文档。仍需由收件人检查文字、进度条和链接是否正常显示。
