# Event sticker backfill

活动贴纸规则：同一个 timeline event，登录账号既有 `event_ratings` 记录，又有至少一条
`event_comments.status = 'approved'` 的记录。匿名身份不直接发放；合并到账号后由应用补授，
或在合并完成后运行本脚本。

## 执行

先预览，只读：

```bash
psql "$DATABASE_URL" -f scripts/sql/event-stickers/10-preview.sql
```

确认 `new_grants` 后执行补发：

```bash
psql "$DATABASE_URL" -f scripts/sql/event-stickers/20-apply.sql
```

脚本是幂等的，重复执行只会插入缺失的 `user_honors`。生产环境执行前按发布流程备份数据库；
本脚本不会自动加入 `scripts/deploy-remote.sh`，需要显式执行。

## 说明

- 只处理 `status = 'approved'` 的留言；`pending` 和 `rejected` 不算。
- 只处理 `interaction_identities.kind = 'account'` 的登录身份；匿名数据需先合并。
- 封禁账号不补发。
- `unlocked_at` 取评分创建时间和最早审核通过时间中较晚的一个。
- 新增 event 贴纸时，需要同时更新两个 SQL 文件的 `sticker` VALUES 列表，并与
  `lib/account-honors.ts` 的 `ACCOUNT_EVENT_STICKER_IDS` 保持一致。
