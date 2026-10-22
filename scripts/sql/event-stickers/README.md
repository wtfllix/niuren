# Event sticker backfill

活动贴纸规则：同一个 timeline event，登录账号既有 `event_ratings` 记录，又有至少一条
`event_comments.status = 'approved'` 的记录。匿名身份不直接发放；合并到账号后由应用补授，
或在合并完成后运行本脚本。

## 标准发布

`./scripts/deploy-remote.sh` 自动同步本目录，并在数据库迁移完成、切换 Web 前调用
`deploy/backfill-event-stickers.sh`：先只读预览；有待补发记录时，生成数据库备份并用
`pg_restore --list` 验证，再执行幂等补发。备份或补发失败会终止发布。
没有待补发记录时直接跳过，不生成额外备份。

## 单独执行

先预览，只读：

```bash
psql -X -v ON_ERROR_STOP=1 "$DATABASE_URL" -f scripts/sql/event-stickers/10-preview.sql
```

确认 `new_grants` 后执行补发：

```bash
psql -X -v ON_ERROR_STOP=1 "$DATABASE_URL" -f scripts/sql/event-stickers/20-apply.sql
```

脚本是幂等的，重复执行只会插入缺失的 `user_honors`。生产环境执行前按发布流程备份数据库；
标准发布已自动执行上述流程；单独执行时也须先备份。

## 说明

- 只处理 `status = 'approved'` 的留言；`pending` 和 `rejected` 不算。
- 只处理 `interaction_identities.kind = 'account'` 的登录身份；匿名数据需先合并。
- 封禁账号不补发。
- 补发事务复用账号生命周期锁，避免与互动写入、匿名合并、封禁和删号并发。
- `unlocked_at` 取评分创建时间和最早审核通过时间中较晚的一个。
- 新增 event 贴纸时，需要同时更新两个 SQL 文件的 `sticker` VALUES 列表，并与
  `lib/account-honors.ts` 的 `ACCOUNT_EVENT_STICKER_IDS` 保持一致。
