# 独立历史互动积分补发 SQL

**验证范围：SQL 主体已在自动创建的隔离 PostgreSQL 17 测试库验证，包括结构安装、预览不写钱包、同键补发重跑、跨规则版本去重、实时奖励同键去重、核对及通知准备。已另行只读查询生产当前归属候选汇总，不能据此证明历史提交资格；应用发布与实际补发是两个独立步骤，发布不会自动向历史账号补发积分。** 测试通过 pg 执行 SQL 主体并替换测试参数，尚未验证实际 psql CLI、生产权限组合、历史证据或生产规模。生产执行记录另存于受控操作报告，不以本说明中的隔离测试结果替代。

## 文件与范围

| 文件 | 用途 | 是否写库 |
| --- | --- | --- |
| `00-structure.sql` | 独立结构迁移：证据审核表、批次/钱包快照表、共用资格函数与奖励键函数 | 只创建辅助结构；不改余额 |
| `10-evidence.csv.example` | 证据导入字段模板，仅表头，没有预置合格记录 | 文件本身不写库 |
| `20-preview.sql` | 只读补发预览、待核实清单、可补发奖励键明细 | READ ONLY 事务，仅查询 |
| `30-apply.sql` | 人工单独执行的正式补发，账本、钱包及批次审计同事务提交 | 会实际发放，当前不得运行 |
| `40-reconcile.sql` | 批次、逐账号与逐流水核对 | READ ONLY 事务，仅查询 |
| `50-notifications.sql` | 为已完成批次的实际到账金额准备未读通知，重复运行不重复创建 | 只写通知，不改余额 |

补活动评分和活动留言，每账号每活动每类 20 分；另补可核验的首次登录便利贴，每账号终身最多 20 分。历史打卡、人物互动、点赞、收藏、竞猜、陪伴时长均不在本脚本补发范围；没有每日 60 分封顶逻辑，不修改公仔价格。

本目录不在自动迁移/部署链中。`deploy/postgres/038-interaction-rewards.sql` 已单独接入 Compose/发布脚本，只创建实时提交凭据和通知表；`039-note-rewards.sql` 扩展该凭据表以支持便利贴（event_id 允许 NULL，增加来源/目标约束），也接入 Compose/发布脚本；不执行本目录的补发、证据导入或通知准备。不要把 `30-apply.sql` 加入自动发布或应用 GET 路径。

## 真实表结构依据与局限

依据 SQL 004/007/008/011/035/037/038/039，以及 `lib/account-server.ts`、`lib/interaction-guard.ts` 和两个 companion repository：

- 活动评分表为 `event_ratings(event_id, device_id_hash, score, created_at, updated_at)`，主键 `(event_id,device_id_hash)`。
- 活动留言表为 `event_comments(id,event_id,device_id_hash,content,status,created_at,...)`，提交成功先 pending。脚本不按分数或观点筛选，也不要求 approved。
- 便利贴表为 `niuren_notes(id,device_id_hash,nickname,content,status,created_at,...)`；系统初始十条种子不属于用户提交，脚本显式排除。奖励目标为账号的 `first`，不是便利贴行 ID，也不按天重复。
- `interaction_identities.kind` 为 anonymous/account/retired；`auth_users."interactionHash"` 表示当前账号身份。匿名合并会改写当前归属，不能证明提交时登录。
- 合并审计只保存分类数量；SQL 008 曾复制人物评分到活动评分表。仅当前 ownership、更新时间、缺少 merge 日志或分数相同，都不足以证明来源。
- `companion_points_ledger` 已有 `UNIQUE(user_id,source,reference_id)`；SQL 037 添加 metadata。余额及累计收入在 `user_companion_stats.available_points/lifetime_earned_points`。

辅助结构不制造这些缺失的历史事实。**证据表默认为空；没有可靠逐条证据时，账号名下的历史记录会列为待核实，不会自动补发。** schema migration 也不从现存内容自动生成 verified 证据。

资格同时要求：现存有效活动评分/留言或便利贴记录、可核验提交当时的有效登录身份、人工核验通过的来源证据、目标/行指纹匹配、接收账号当前存在且未封禁、当前账号 identity 有效且不是 retired、时间在截止前。证明来自匿名或人物评分迁移的记录应写 excluded，不因合并转为合格。

已删除活动留言/便利贴仅能从 `auth_audit_events` 取得部分 id，不能复原完整提交目标和身份；脚本将可识别的缺失留言 id 去重列为 `needs_review_deleted_record`，不予发放。没有删除审计的已丢失记录无法计数，不能把本预览数字称为完整历史总量。此版不自动为已删除记录构造奖励；若以后有完整备份证据，应另行评审恢复核验方案。

## 环境与权限准备（后续操作，本轮不执行）

目标语法为 PostgreSQL 15+，仓库开发依赖使用 PostgreSQL 17。执行者需先在隔离库导入仓库对应 schema，验证权限、PL/pgSQL、事务与并发行为，再评审目标环境。

使用 psql；所有文件内置 ON_ERROR_STOP，并自行管理 BEGIN/COMMIT，**不要额外使用 `--single-transaction`、外包 BEGIN，或在持续交互会话中忽略错误后手动 COMMIT**。命令示例使用预先配置的 `PGSERVICE`（连接信息由操作者提供），不读取仓库 `.env.local`、不硬编码生产地址或密码；`psql -X` 禁止 psqlrc 注入行为。

先检查数据库名称及表结构，准备备份；00 的 preflight 仅检查核心表、metadata 和必要唯一约束，不能代替完整 schema 比对。辅助 schema 内采用 CREATE IF NOT EXISTS / CREATE OR REPLACE，可重复部署同一版本；00 会在同事务内为旧证据表补 `proven_target_id` 并替换来源/verified 约束，保留既有活动证据，不制造便利贴合格证据；如果已有人修改辅助对象形状，应先人工比对，不能依靠 IF NOT EXISTS 自动纠正不兼容 schema。

辅助 schema/table/function 均撤销 PUBLIC 权限。建议结构/证据维护者与只读预览者分离；按实际角色名显式授予所需权限，不要把证据表写权限授予匿名或普通应用账号。只读预览角色需要：

- 辅助 schema 的 USAGE，辅助视图/证据/审计表的 SELECT，共用只读函数的 EXECUTE。
- 本脚本读取的 public 表 SELECT（函数为调用者权限，不是 SECURITY DEFINER）。
- 正式执行者另需 stats/ledger 写入、相关 sequence 权限、辅助 run/audit 写入及执行所需行锁权限。PostgreSQL 的 FOR SHARE 也需要对应表至少一个字段的 UPDATE 权限：涉及评分、留言、便利贴和证据表，所以正式执行者应为受控维护角色，不能复用只读角色。脚本不会 UPDATE 这些内容/证据表。具体权限组合尚未在实际数据库验证。

## 执行顺序

以下均为后续生产操作示例；测试仅在隔离库运行，没有运行正式生产补发。`cutoff` 必须由业务确定，含明确时区，是排他上界，不可用客户端时间。示例变量不代表已经批准的日期或批次。

### 1. 安装独立辅助结构

```sh
PGSERVICE=REPLACE_WITH_REVIEWED_SERVICE psql -X -v ON_ERROR_STOP=1 \
  -f scripts/sql/interaction-points/00-structure.sql
```

这一步只创建 `companion_reward_ops` 下的三个表、原始候选视图、共用函数，并升级旧版证据表约束。不会 ALTER 现有钱包/账本，不增加任何积分，不安装触发器或实时发奖钩子。

### 2. 先预览，收集待核实记录

```sh
PGSERVICE=REPLACE_WITH_READONLY_SERVICE psql -X -v ON_ERROR_STOP=1 \
  -v cutoff=REPLACE_WITH_ISO_TIMESTAMP_WITH_TIMEZONE \
  -f scripts/sql/interaction-points/20-preview.sql > preview-before-review.txt
```

预览为 REPEATABLE READ / READ ONLY，一次文件的所有报表来自同一快照，不创建钱包、ownership、临时表或占位流水。输出：

- 符合资格人数，另报有待补发奖励的人数。
- 去重后未发评分笔数、活动留言笔数、便利贴奖励笔数（每账号至多一笔）、总分、单人最高补发积分。
- 无法确认资格的原始记录数（包括已知删除线索）及原因明细。
- 已发跳过键数，以及已有同键但金额/类型不符的冲突数。
- 每个 user/source/reference_id/amount/evidence_id 的明细。

默认没有审核证据时，0 笔可发是「尚无证据获准」，不表示历史上没有有效登录互动。`observed_user_id` 是当前归属，仅供核验，**不是资格证明**；`evidence_user_id` 来自审核证据。

### 3. 人工核实来源并导入证据

复制 `10-evidence.csv.example` 为单独的受控 CSV，逐条填入可信请求日志、不可变提交记录或经过核实的历史备份证据。不得仅以「当前属于账号」填 verified。需要确认当时账号未封禁、真实用户提交；活动奖励还需排除人物评分复制，活动 ID 在仓库内容/可信历史档案中可核验。

字段约定：

- `source_table`：event_ratings / event_comments / niuren_notes。
- `record_key`、`row_fingerprint`：从预览原样复制，不能猜。评分键是 `[event_id,device_id_hash]` 的规范 JSON 文本，活动留言/便利贴键是十进制 id；CSV 中 JSON 引号必须按标准 CSV 转义。
- `decision`：verified / excluded / unresolved；`submission_origin`：account_event_submission / account_note_submission / anonymous_submission / retired_submission / person_rating_copy / unknown。
- verified 均要求 confirmed_user_id、submitted_at（带时区）、valid_submission=true、evidence_ref、review_note、reviewed_by。活动证据另要求 origin=account_event_submission 和 proven_event_id；便利贴证据另要求 origin=account_note_submission、proven_event_id 留空、proven_target_id=first。缺任一必要项会被约束拒绝；不能把便利贴 ID 填成活动目标。
- evidence_ref 必须能定位真实证据；row_fingerprint 只是变更检测，不是登录证明。评级/内容/归属变化会使旧证据指纹失配并回到待核实；审核状态变化不会因观点影响奖励。

例如由维护者在 psql 中执行（只导入证据，不发积分）：

```text
BEGIN;
\copy companion_reward_ops.submission_evidence(source_table,record_key,row_fingerprint,decision,submission_origin,confirmed_user_id,proven_event_id,submitted_at,valid_submission,evidence_ref,review_note,reviewed_by,proven_target_id) FROM '/REPLACE/approved-evidence.csv' WITH (FORMAT csv, HEADER true)
COMMIT;
```

这个人工 COPY 示例不做 upsert；重复 source_table/record_key 会报错并整次导入回滚，不会重复增加积分。更正既有审核应保留原始审核文件并按记录单独复核 UPDATE，不删除账本来“重试”。正式发放时会把使用的证据引用/审核信息及行指纹快照写入流水 metadata，之后修改证据表不会抹掉已发流水中的快照。

重新运行 20，保存复核后的完整预览。若 conflicting_existing_rewards 非零，先调查旧账本，不自动补差额或删流水。

### 4. 单独执行正式补发

**当前只准备脚本，不执行。** 这一步未来会真实增加余额。为每次新执行生成新的 UUID；相同 UUID 只可用于重试同一 cutoff/rule_version/approved_by。rule_version 不参与奖励去重。

```sh
PGSERVICE=REPLACE_WITH_REVIEWED_WRITER_SERVICE psql -X -v ON_ERROR_STOP=1 \
  -v run_id=REPLACE_WITH_UUID \
  -v cutoff=REPLACE_WITH_REVIEWED_CUTOFF \
  -v rule_version=1 \
  -v approved_by=REPLACE_WITH_OPERATOR \
  -v confirm=APPLY_INTERACTION_POINTS \
  -f scripts/sql/interaction-points/30-apply.sql > apply-result.txt
```

30 与 20 均调用 00 定义的 `assess_candidates` / `eligible_rewards`，不复制两套资格判定。正式执行会在行锁内重新核验；预览不冻结在线数据，后续修改/审核或实时发奖可能改变最终笔数，应重新预览并对比执行结果。

整个补发批次使用同一事务：工具批次锁 `(731126,38)` → 原应用 lifecycle 共享锁 `(731126,11)` → 按 user_id 顺序锁 stats → 证据与业务记录行锁 → 资格复验 → 原账本 INSERT ON CONFLICT RETURNING → 仅对实际新行增加可用余额和累计收入 → 保存钱包前后快照 → 一起 COMMIT。不修改时长、余数、daily 统计、session、ownership、selected companion 或商品。

每笔流水的 balance_after 由已锁余额加该笔金额计算。重复键不更新钱包；失败时所有本批流水、余额增量、run/audit 都回滚。批次锁避免两个补发进程互相交错；与心跳/购买仍以原 stats 行锁串行。隔离测试已验证补发重跑与实时同键不会重复到账，以及实时奖励与心跳并发不丢增量；尚不能据此断言所有补发/购买竞争、生产规模及锁超时场景已验证。

同 run_id、同参数的已完成批次直接 no-op；换 run_id 或 rule_version 仍命中原奖励唯一键，已发目标不会再次到账。失败回滚后可以用同 run_id 重试。相同 run_id 参数不同则拒绝。单批事务会持有全部涉及账号的锁至提交，超时自动失败回滚；应在隔离环境确认规模和超时，不擅自增加线上 timeout。

### 5. 执行后核对

```sh
PGSERVICE=REPLACE_WITH_READONLY_SERVICE psql -X -v ON_ERROR_STOP=1 \
  -v run_id=REPLACE_WITH_EXECUTED_UUID \
  -f scripts/sql/interaction-points/40-reconcile.sql > reconcile-result.txt
```

预期：批次存在且 completed_at 非空，batch_matches=true，逐账号差异清单和流水差异清单均为 0 行：

```text
本批实际新增流水 SUM(amount)
  = run.inserted_points
  = wallet_audit.inserted_points 合计
  = 锁定快照 available_after - available_before 合计
  = 锁定快照 lifetime_after - lifetime_before 合计
```

同时逐账号比对 ledger id 集合、行数、金额和逐笔 balance_after。不存在的 run_id 不输出成功结果，不应被当作“零元补发成功”。

当前钱包数值只作参考：补发后仍可能有陪伴收入或消费，不能简单用「现在余额－旧预览余额」核对本批。若账号删除，仓库现有 FK 会级联删除其钱包/账本；辅助审计保留，核对会暴露缺失，不可误报全匹配或擅自重发。

### 6. 核对后单独准备用户通知

先部署或在受控环境应用 `038-interaction-rewards.sql`，并完成 40 核对；然后为确认成功的批次单独执行：

```sh
PGSERVICE=REPLACE_WITH_REVIEWED_WRITER_SERVICE psql -X -v ON_ERROR_STOP=1 \
  -v run_id=REPLACE_WITH_EXECUTED_UUID \
  -f scripts/sql/interaction-points/50-notifications.sql
```

50 校验批次已完成，逐用户核对审计中的 ledger_ids、实际 earn 流水金额/笔数与批次记录，按实际新增金额创建通知；0 分不创建，唯一键 `(user_id,backfill_run_id)` 防重复。脚本不发放积分。通知失败可以单独重试，不应重跑补发来制造通知。

用户下次登录进入网站后显示“历史互动积分已补发，共 +N 积分”，展示后通过鉴权 POST 保存服务端已读。查询通知和标记已读均不发奖。正常确认后刷新/跨设备不再提示；展示后断网或多设备竞争仍可能重复展示，不能把 UI 通知称为跨设备恰好一次。

核对通知准备结果（run_id 替换为已执行批次）：

```sql
SELECT user_id,backfill_run_id,amount,created_at,read_at
FROM point_reward_notifications
WHERE backfill_run_id = :'run_id'::uuid
ORDER BY user_id;
```

## 实时奖励共享的固定契约

| 奖励 | source | reference_id | amount |
| --- | --- | --- | ---: |
| 活动评分 | event_rating | `event:<活动ID>` | 20 |
| 活动留言 | event_comment | `event:<活动ID>` | 20 |
| 首次便利贴 | niuren_note | `first`（每账号终身一次） | 20 |
| 每日打卡（本工具不补） | daily_checkin | `day:YYYY-MM-DD`（上海日期） | 10 |

实时实现 `lib/interaction-rewards.ts` 已采用与这些 SQL 函数一致的规则，隔离测试逐项比较两者结果，并沿用 `(user_id,source,reference_id)` 唯一约束；入口、backfill/realtime、rule_version、留言行 id 均不能进入去重键。metadata.issuance_mode/backfill_run_id 只用于审计。应用写入口已接入实时奖励；此目录自身不安装实时发奖钩子。首次成功插入的新活动评分才走实时奖励；修改旧评分不自动推定历史资格。新增有效活动留言按本次实际提交判断，仍按账号/活动去重。便利贴首次有效登录发布按账号终身去重，追加、跨天、删除重发或更改规则版本均不重新领奖；历史补发与实时提交争用同一个 `niuren_note/first` 键。匿名合并不触发奖励；随后真正登录发布的新便利贴可获得尚未领取的首次奖励。

## 实际数据库验证待办

现有隔离测试覆盖范围见文首及 `tests/interaction-rewards.integration.test.ts`。以下仍是执行前的完整验收清单，不能把部分自动化覆盖视为所有权限、证据、并发和生产规模场景均已验证：

1. 按仓库 schema 安装 00，两次安装成功且钱包/账本无新增积分。
2. 空证据时账号归属记录只待核实；匿名、retired、封禁、人物复制和指纹失配不获奖；高低分与 pending/rejected 不改变奖励分值。
3. 同用户同活动多条留言只 20 分，评分另 20 分；同账号多条便利贴合计最多 20 分，和实时发放共享同键；只读角色能运行 20/40 且不能写入业务表。
4. 正式发放后同 UUID 重跑、换 UUID 重跑、换 rule_version 重跑均不重复到账。
5. 与未来实时同键发奖竞争，仅一次 INSERT 成功；与心跳及购买并发无丢增量，balance_after 正确。
6. 注入 ledger INSERT 或 wallet UPDATE 失败，所有本批写入回滚；锁超时也整体回滚。
7. 并发修改证据、评分、留言，必须锁内重新核验或跳过，不能使用失效证据。
8. 核对 40 的批次/逐账号/逐流水结果；后续陪伴入账与消费不影响批次快照核对；人为制造差异能被识别。

自动化只在临时测试库使用合成账号与证据运行；没有通过历史证据确认的真实符合资格人数或补发金额；只读当前归属候选汇总不代表资格验证，也不代表生产补发成功。后续仍须验证 psql 命令、只读/执行角色权限、故障注入、生产规模和证据完整性。
