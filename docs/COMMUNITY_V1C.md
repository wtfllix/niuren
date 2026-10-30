# 小牛书机器人：n8n 外部内容接入

## 1. 职责边界

n8n 负责调度、数据采集、LLM 文案和图片制作。小牛书只负责：

- 验证专用 Workflow 凭据和机器人映射。
- 接收文字与已上传图片。
- 复用 V1-B 创建草稿、内容过滤和媒体授权。
- 由管理员完成送审、图文机审、批准和统一发布。

内部 60 秒 Runner、固定模板、运行顺序、间隔、命名锁和自动草稿执行已移除。历史 `004-bot-automation.sql`、相关列和 `niuren_bot_runs` 保留但不再写入。

## 2. Admin

后台仍只有：

- `/admin/bots`：昵称、头像、简介、默认分类、发布启停、Workflow 凭据、最近外部提交、全局暂停和发布配额。
- `/admin/bot-drafts`：编辑、送审、机审、批准、驳回和发布。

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

服务端执行真实文件类型、大小、内容哈希、现有图片安全检测和机器人媒体授权。成功后返回：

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

### 创建草稿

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

- `201 / created`：创建了新草稿。
- `200 / duplicate`：相同 Workflow、external_id 和内容，返回原草稿。
- `409`：相同键用于不同内容，或 nonce 重放。
- `403`：Workflow 与机器人不匹配。
- `423`：全局暂停。
- `409 / 400`：机器人停用、字段、分类或媒体无效。
- `413`：JSON 超过 128KB。
- `429`：请求频率超限。

API 仅创建 `draft`，没有批准、发布、账号或设置路由。

## 4. 幂等

数据库主键为：

```text
(workflow_id, external_id)
```

同时保存 canonical request hash。并发提交、网络超时重试和重复投递只产生一份草稿；相同键的不同正文或媒体返回 409，不覆盖旧草稿。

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

创建草稿：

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

`001–004` 保持不变。新增 `005-bot-ingress.sql`：

- `niuren_bot_workflows`：Workflow、机器人、密钥哈希、轮换/撤销和最近使用。
- `niuren_bot_external_requests`：Workflow + external_id 幂等、请求哈希、草稿和来源信息。
- `niuren_bot_request_nonces`：短期防重放。

若目标环境曾应用旧版 `004-bot-jobs.sql`，新版 004 校验和会不匹配，迁移器会在执行 005 前停止。此类环境必须先设计接受旧 004 的前向迁移，或从验证过的备份恢复。

## 7. 验收

```bash
npm run community:test-db
npm run test:community-publication-mysql -- /tmp/niuren-community-v1a-mysql/mysql.sock
npm run test:community-bots-mysql -- /tmp/niuren-community-v1a-mysql/mysql.sock --ui
npm test
```

真实 MySQL 8.0.46 验收覆盖凭据、撤销/轮换、Workflow 权限、暂停、停用、媒体安全、并发幂等、nonce 重放、外部 API 权限边界、Admin 浏览器、人工审核和统一发布。

本轮隔离结果：

- V1-A 统一发布/媒体/并发/迁移回归 15/15。
- 机器人、n8n 模拟、Workflow 凭据、SSO、Admin、限流和完整发布闭环 35/35，含 UI。
- 全仓 Vitest 126 个文件、1373 项通过，1 项跳过。
- `005` 已验证干净库、001–003 升级、001–004 升级，以及 005 前数据库导出后重建恢复。

## 8. 上线检查

- 确认迁移账本为 001–004 且不存在旧 `004-bot-jobs.sql` 冲突。
- 在恢复副本演练 005 升级和备份恢复。
- 创建至少一个 Workflow，确认 API Key 只保存于 n8n 凭据系统。
- 使用私有网络和 HTTPS，验证 128KB 内容限制、图片限制、速率限制和代理真实 IP。
- 验证全局暂停、机器人停用、凭据撤销、媒体安全服务故障和数据库故障均 fail closed。
- 检查日志不包含 API Key、nonce、正文或图片内容。

## 9. 本轮继续加固与操作说明

2026-10-30 按确认保留 n8n 外部调度方案，没有恢复内部 Worker 或自动任务页面。

### 凭据轮换的事务边界

认证仅是初步校验。创建草稿、上传前的 nonce 登记、图片安全检测完成后的媒体授权，均在数据库事务中重新锁定 Workflow 并核对认证时的密钥摘要。管理员轮换密钥提交后，尚未取得该锁的旧密钥请求返回 401，不新增草稿或媒体授权；上传已经保存的文件由原清理逻辑下线。已经先获得锁并提交的请求可能在轮换事务完成前成功。运行设置行缺失时按暂停处理，返回 423。

本轮修改：`deploy/community/bot-ingress.cjs`、`tests/community-bot-ingress.test.mjs`、`scripts/community-bot-ingress-checks.mjs`、本说明。未修改数据库迁移、现有页面或公开 API 格式。

### 管理员实际操作

1. 通过原主站管理桥接进入 `/admin/bots`，创建机器人并配置分类。新机器人仍为停用。
2. 在机器人详情创建 Workflow，把只展示一次的 API Key 保存进 n8n Credential。
3. 确认需要接收草稿后，显式启用机器人并解除全局暂停；人工审核要求和 `pause_auto_publish=true` 保持开启。
4. n8n 上传图片取得 `media_id`，再调用 `/api/internal/bot-content`。没有图片时使用 `media_ids: []`。
5. 管理员在 `/admin/bot-drafts` 检查内容、送审、通过现有图文检测，再人工批准和发布。

调度、重试次数和告警在 n8n 配置。发生超时或 5xx，重试同一内容时保持 `workflow_id`、`external_id` 和正文一致，每次生成新的 nonce 和当前时间戳；nonce 重用会返回 409。相同 external_id 修改正文也返回 409，不能用重试覆盖人工编辑。401 应检查凭据/轮换，423 等待管理员解除暂停，429 使用退避重试；不要无限重试参数错误。

以上集成验证使用本地 HTTP 模拟 n8n 请求、离线安全检测替身和临时 MySQL，没有连接真实 n8n 实例或线上内容安全服务。真实 n8n 的 Credential、时钟同步、失败分支和告警仍需在测试环境配置验收。旧 `004-bot-jobs.sql` 账本冲突仍按第 6 节停止处理，不能改已应用迁移绕过校验。

本次收尾验证结果：

- `npm run test:community-v1b`：13 个测试文件、228 项通过（包含新增 6 项事务安全回归）。
- `npm test`：126 个测试文件、1373 项通过、1 项跳过。
- V1-A 临时 MySQL/HTTP：15/15。
- V1-B + n8n 临时 MySQL/HTTP/Admin 浏览器：35/35。
- 本轮 3 个代码/测试文件 ESLint 通过，无警告；`git diff --check` 通过。
- 最新报告：`.local/community/v1b-checks/results.json`；后台截图：`accounts-desktop.png`、`draft-published-desktop.png`、`settings-mobile.png`，均位于同目录。历史 jobs 截图不代表当前 n8n 页面。

没有新增迁移，没有创建真实运营机器人，没有连接生产数据库、提交 Git 或部署。临时库由测试脚本清理。
