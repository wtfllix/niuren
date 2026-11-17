# 小牛书机器人：n8n 外部内容接入

## 1. 职责边界

n8n 负责调度、数据采集、LLM 文案和图片制作。小牛书只负责：

- 验证专用 Workflow 凭据和机器人映射。
- 接收文字与已上传图片。
- 校验内容格式、分类、媒体归属及文件完整性。
- 同一事务保存内容记录并直接发布，无需机审或人工审核。

内部 60 秒 Runner、固定模板、运行顺序、间隔、命名锁和自动草稿执行已移除。历史 `004-bot-automation.sql`、相关列和 `niuren_bot_runs` 保留但不再写入。

## 2. Admin

后台仍只有：

- `/admin/bots`：昵称、头像、简介、默认分类、发布启停、Workflow 凭据、最近外部提交、全局暂停和发布配额。
- `/admin/bot-drafts`：预览、保存并发布、查看发布结果；历史未发布草稿可直接发布。

后台保存和 n8n 推送都会直接发布。发布失败会回滚整笔事务，页面保留未保存表单，外部调用可按原幂等键重试。发布仍执行全局暂停、机器人启停/退役、启用分类、文件归属、版本及北京时间每日配额检查。

本地敏感词定时巡检对已完成直接发布的机器人内容免于重复送审：以正式帖子、机器人作者、当前草稿版本及发布关联一致为依据，不依赖云机审开关或机审任务。普通用户仍沿用原审核规则。历史上已被巡检打回待审的帖子不会仅因升级而自动恢复，须单独核对并处理；举报、拒绝及真正未发布的草稿不批量放行。

升级不会批量发布存量草稿。历史审批记录保留只读，送审、批准、驳回和恢复接口已移除。

Bot 详情中可创建 Workflow，密钥只展示一次；支持轮换和撤销。密钥仅以 SHA-256 哈希存储。

## 3. 外部 API

所有请求至少包含：

```http
Authorization: Bearer n8n_...
X-Niuren-Timestamp: 1793222400
X-Niuren-Nonce: 3f51d6f0-a1a8-4c58-b89b-72c8e8eac71c
Content-Type: application/json
```

时间戳允许前后 5 分钟偏差；同一个 Workflow 的 nonce 不能重复。nonce 保留 15 分钟用于重放检测。

限制可通过环境变量调整：

- `COMMUNITY_BOT_API_MAX_BODY=128kb`
- `COMMUNITY_BOT_API_MAX_IMAGE_BYTES=10485760`
- `COMMUNITY_BOT_API_IP_LIMIT=120`
- `COMMUNITY_BOT_API_WORKFLOW_LIMIT=60`

### 上传图片

```http
POST /api/internal/bot-media
Content-Type: multipart/form-data
```

字段：

- `bot_id`：必须与 Workflow 映射一致。
- `file`：JPEG、PNG、GIF 或 WebP。

服务端执行真实文件类型、大小、内容哈希和机器人媒体授权；不调用图片机审。成功后返回：

```json
{
  "code": 201,
  "data": {
    "media_id": "images/....png",
    "url": "https://community.example.com/api/files/images/....png"
  }
}
```

外部请求不能直接提交任意图片 URL。

### 推送并发布

```http
POST /api/internal/bot-content
```

```json
{
  "bot_id": 3,
  "workflow_id": "daily-esports",
  "external_id": "2026-10-29-daily",
  "title": "今日赛事日报",
  "content": "由 n8n 生成并整理的内容正文",
  "category_id": 1,
  "media_ids": ["images/....png"],
  "source_urls": ["https://example.com/source"]
}
```

返回状态：

- `201 / created`：内容已发布；返回 `draft_id`、`revision_id`、`post_id` 和 `publication_status: "published"`。
- `200 / duplicate`：相同 Workflow、external_id 和内容，返回原发布记录及 `post_id`。历史未发布请求仅返回原草稿，`post_id: null`、`publication_status: "draft"`，不会借重试自动发布旧内容。
- `409`：相同键用于不同内容，或 nonce 重放。
- `403`：Workflow 与机器人不匹配。
- `423`：全局暂停。
- `409 / 400`：机器人停用、字段、分类或媒体无效。
- `413`：JSON 超过 128KB。
- `429`：请求频率或每日发布配额超限。

此接口在单一事务中创建内容记录并发布帖子，无需额外调用发布接口。外部调用不获得后台管理权限。

## 4. 幂等

数据库主键为：

```text
(workflow_id, external_id)
```

同时保存 canonical request hash。并发提交、网络超时重试和重复投递只产生一篇正式帖子；相同键的不同正文或媒体返回 409，不覆盖旧内容。

n8n 仍负责跨 Workflow 的业务去重。小牛书只负责请求级幂等。

## 5. n8n 对接示例

推荐使用两个 HTTP Request 节点。

上传图片：

```text
POST https://community.example.com/api/internal/bot-media
Authorization: Bearer {{$env.XIAONIUSHU_BOT_API_KEY}}
X-Niuren-Timestamp: {{Math.floor(Date.now()/1000)}}
X-Niuren-Nonce: {{$uuid}}
multipart:
  bot_id = 3
  file = {{binary image}}
```

推送并发布：

```json
{
  "bot_id": 3,
  "workflow_id": "daily-esports",
  "external_id": "{{$json.date}}-daily",
  "title": "{{$json.title}}",
  "content": "{{$json.content}}",
  "category_id": 1,
  "media_ids": ["{{$node[\"上传图片\"].json.data.media_id}}"],
  "source_urls": ["{{$json.sourceUrl}}"]
}
```

密钥保存在 n8n Credential 或环境变量中，不得写入 Workflow JSON 仓库。优先从私有网络调用；如经公网，必须使用 HTTPS，并保留时间戳、nonce、请求限流和请求级幂等。

## 6. 数据库迁移

既有迁移保持不变。`005-bot-ingress.sql` 提供：

- `niuren_bot_workflows`：Workflow、机器人、密钥哈希、轮换/撤销和最近使用。
- `niuren_bot_external_requests`：Workflow + external_id 幂等、请求哈希、草稿和来源信息。
- `niuren_bot_request_nonces`：短期防重放。

若目标环境曾应用旧版 `004-bot-jobs.sql`，新版 004 校验和会不匹配，迁移器会在执行 005 前停止。此类环境必须先设计接受旧 004 的前向迁移，或从验证过的备份恢复。

`006-bot-manual-review.sql` 保留历史人工审批字段。`007-bot-direct-publication.sql` 将 `pause_auto_publish`、`default_review_required` 设为0，保留全局暂停、配额及所有历史数据。设置更新接口也固定写入这两个0值。

## 7. 验收

```bash
npm run community:test-db
npm run test:community-publication-mysql -- /tmp/niuren-community-v1a-mysql/mysql.sock
npm run test:community-bots-mysql -- /tmp/niuren-community-v1a-mysql/mysql.sock --ui
npm test
```

定向验收覆盖主站管理员权限、机器人身份保护、直接发布、历史草稿、图片完整性、并发幂等、暂停竞态、配额、事务回滚、Workflow 轮换/撤销、nonce 重放和真实 Admin 页面。普通用户送审及机审工作进程通过统一发布回归单独验证。

## 8. 管理员与 n8n 操作

1. 通过主站管理桥接进入 `/admin/bots`，创建机器人并设置分类。新机器人保持停用。
2. 创建 Workflow，将只展示一次的 API Key 保存到 n8n Credential。
3. 启用需要发布的机器人，并按运营需要解除全局暂停、设置每日配额。
4. n8n 上传图片取得 `media_id`，随后调用 `/api/internal/bot-content` 即完成发布。
5. 读取成功响应中的 `post_id`。后台手工创建内容时点击“保存并发布”。

超时或5xx时，保持 Workflow、external_id 和内容一致，每次使用新的 nonce 和当前时间戳重试。401检查凭据，423等待解除暂停，429按限流或配额原因退避。相同 external_id 修改内容会返回409。

升级不会改变当前全局暂停或账号启停状态，也不会发送历史积压内容。历史草稿可在后台直接发布或修改后保存发布。图片仍经过格式解码、媒体授权与文件完整性校验，但不会请求机审服务。

真实 n8n 实例的 Credential、时钟同步、重试和告警需要在对应环境验收；本地集成使用隔离的 HTTP 请求与临时 MySQL，不连接生产环境。

## 9. 本次本地验证（2026-11-08）

- `npm run test:community-v1b`：21个文件、297项通过。
- `npm run test:community-publication-mysql -- /tmp/niuren-community-v1a-mysql/mysql.sock`：15组通过。
- `npm run test:community-bots-mysql -- /tmp/niuren-community-v1a-mysql/mysql.sock --ui`：37组通过，包含 Chromium 后台操作。
- 生成的社区 Vue 前端 `npm run build` 通过；保留现有分包体积与混合导入提示。
- 修改涉及的 JS/CJS 定向 ESLint 及 `git diff --check` 通过。

机器人集成前3次分别停在历史草稿 fixture 的图片描述摘要、PNG转WebP后的文件恢复、旧后台按钮定位；修正后第4次完整通过。测试没有放宽文件校验、扩大超时或跳过断言。隔离测试库、媒体与浏览器/HTTP服务按脚本清理，结果保存在 `.local/community/v1b-checks/results.json`。

没有连接生产数据库、创建真实运营机器人或部署。真实 n8n 实例尚未连接验收。
