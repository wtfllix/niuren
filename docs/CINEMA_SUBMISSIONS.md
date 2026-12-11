# 放映厅用户投稿

## 目标

`/cinema` 提供用户切片投稿入口。公开表单只包含两个字段：

1. 游戏名
2. B 站视频链接

投稿不会直接发布，也不会自动创建公开展示内容。管理员核对后，通过现有切片录入流程补充标题、作者、封面、分类和发布时间。

## 前端

- `components/cinema/cinema-submission-composer.tsx` 从页面左侧弹出投稿纸面。
- 使用原生 `<dialog>`，支持 Escape、遮罩关闭、焦点回到入口和移动端全宽展示。
- 视频字段支持标准 B 站视频地址、`b23.tv` 短链或纯 BV 号。
- 提交成功提示为“管理员核对并收录后出现”，不暗示已经发布。

## 服务端

- `POST /api/v1/cinema/submissions`
  - 校验 JSON、同源来源、请求体大小；
  - 使用站点互动设备身份和内存 IP/设备限流；
  - 安全解析短链并标准化为站内支持的 B 站视频；
  - 已收录视频直接返回冲突；
  - 每设备 24 小时最多 5 条数据库投稿；
  - 保存到 `cinema_submissions`，状态为 `pending`。

管理员接口：

- `GET /api/manage/cinema/submissions?status=pending|reviewed|rejected|all`
- `PATCH /api/manage/cinema/submissions/[id]`，状态仅允许 `reviewed` 或 `rejected`。

## 后台流程

`/manage/cinema` 的“用户投稿”标签页显示游戏名、标准化视频、状态和提交时间。

- “带入录入”把投稿链接放进现有切片表单；若已有同名游戏会自动选中。
- 若无同名游戏，会预填新建游戏名称，管理员确认分类后再解析和保存切片。
- “已处理”只表示该投稿已经人工处理；“忽略”表示不收录。
- 最终发布仍使用原切片管理权限和草稿/发布流程。

## 数据与迁移

`deploy/postgres/046-cinema-submissions.sql` 创建 `cinema_submissions`：

- 保存规范化 B 站视频标识、分 P、游戏名和提交设备哈希；
- 不保存 IP；
- `pending/reviewed/rejected` 状态；
- pending/reviewed 的同一视频只能有一条记录；rejected 后允许再次投稿；
- 标准发布脚本在 044 影视厅结构后检查并应用 046。

## 验证

- `npm test -- tests/cinema-submissions.test.ts tests/cinema-video-link.test.ts`
- `npm test -- tests/cinema.integration.test.ts`
- `npm run test:cinema-ui`
