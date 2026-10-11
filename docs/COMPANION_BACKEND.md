# 三千牛棚 · 直播伴侣后端 V1

本文记录 Companion V1 后端契约。现已提供 `/companion` 前端页面，Chrome 应用窗口启动命令见 [COMPANION.md](COMPANION.md)；当前无消费、商城、等级、XP 或背包。

## 接口

所有响应（包括错误）为 `Cache-Control: private, no-store`。

| 方法 | 路径 | 请求 | 身份 |
| --- | --- | --- | --- |
| GET | `/api/v1/companion/stats` | 无参数 | 可选登录；游客为 `{user:null,stats:null}` |
| POST | `/api/v1/companion/sessions` | `{creationKey: UUID}` | 网站 session |
| POST | `/api/v1/companion/sessions/[id]/heartbeat` | `{seq: positive safe integer}` | 本人 session |
| POST | `/api/v1/companion/sessions/[id]/end` | `{}` | 本人 session |

POST 必须使用站点允许的 Origin、application/json、最多 1024 字节正文，拒绝多余字段和查询参数。Session ID 为服务端 UUID；creationKey 由客户端生成，一次创建的所有重试复用同一个 key。用户资料始终从既有账号表与展示勋章读取；GET 不创建账务或 session 行。

初始 ackSeq=0。新 heartbeat 必须为 ackSeq+1；相同 seq 返回当前统计和 0 新增时长/积分，不推进任何 cursor；旧 seq、跳 seq 为 409 `COMPANION_SEQ_CONFLICT`，携带 ackSeq。客户端应串行发送，在重试成功前不递增。结束幂等，无尾段结算，已结束 session heartbeat 为 409。

## 直播 authority 和计时

固定房间 116864，通过现有配置与 discovery 查找监听器内部 UUID，使用服务端 Bearer 请求 `/api/v1/rooms/:id/live-status`。只依赖该接口的 status，不解释 raw liveStatus，不使用旧 `/api/v1/danmu/live`。所有用户共享进程内 5 秒缓存与 single-flight；失败不保留 stale LIVE，返回 UNKNOWN 并允许下一次重试。

取得 authority 后才开启数据库事务；取得用户锁后按 PostgreSQL `clock_timestamp()` 再检查 valid_until。过期、未来观测或缺少有效时间均为 UNKNOWN。数据库正确性不依赖进程缓存或内存限流。

heartbeat 间隔建议 30 秒，最大连续 gap=75 秒。仅上一次用户级 presence 与当前 authority 均 LIVE，且 `0 < gap <= 75` 时，新增 `floor(gap)` 秒。合法新 heartbeat 无论状态均推进用户 cursor，OFFLINE/UNKNOWN 不计时，恢复 LIVE 第一拍仅重建 baseline。它表示认证客户端持续联系服务器，不证明真人观看。

首次创建 session 初始化 baseline；同状态近期 cursor 不因新窗口推进；过期、倒退或状态变化的 cursor 保守重置。重复 creationKey 不重建 baseline，也不重启已结束 session。结束不修改其他窗口的用户 presence。

每次 floor 丢弃该区间不足一秒的尾部，属于 V1 保守计时规则；极高频 heartbeat 不会获得额外时间，可能少计时间。监听器 60 秒平台 poll 的下播发现延迟保持原样，主站不猜真实下播时刻。

## 事务与积分

同一个 pg PoolClient 中：账号生命周期共享锁 -> 有效账号/auth session 复查 -> stats 行 FOR UPDATE -> 本人 companion session FOR UPDATE -> seq 校验 -> 数据库时间与 authority 有效期 -> 秒数/每日/余数/余额/session -> 必要流水 -> COMMIT。全部失败回滚；不同用户不共用排他账务锁。

60 秒发放 1 积分，使用当前余数计算，余数范围 0–59。两个独立持久余额 lifetime_earned_points / available_points 同时增加，不通过历史总秒数重算。BIGINT 在 API 转数值前检查 JS safe integer，超界请求失败，写事务回滚。

上海日期复用 `getShanghaiDateString()`。最多 75 个完整秒按完成时间（半开区间）拆日；跨过 60 秒门槛时按完成瞬间归属 earned_points，包括恰好午夜时归属新日。daily earned_points 不等于 daily seconds/60。零秒但午夜获得积分时允许仅有积分的 daily 行。

仅积分增加才写一条流水；一次 +2 为一条 amount=2。reference_id 为 `<session UUID>:heartbeat:<seq>`，UNIQUE(user_id,source,reference_id)，规则版本不参与去重。余额 authority 是 stats；balance_after 是快照。业务不更新历史流水；schema 保留 spend/adjustment 类型但没有消费 API。用户删除按既有模式级联删除全部四表数据。

限流是进程内固定一分钟窗口：用户创建 30、heartbeat 180、结束 60 次；IP 合计 600 次，最多 10000 个 bucket。它仅保护负载，账务仍由 PostgreSQL 保证。

## 验证与部署

`npx vitest run tests/companion-accounting.test.ts tests/companion-live-status.test.ts tests/companion.integration.test.ts tests/companion-nginx.test.ts tests/companion-rate-limits.test.ts`。集成测试沿用项目 Embedded PostgreSQL，每次新建临时独立数据库，不连接开发/生产数据库。

Migration 035 创建四表，Compose 新库初始化与发布脚本（备份后迁移，再切换 Web）已接入。Nginx 示例新增 stats GET、sessions POST、UUID heartbeat/end POST 的精确白名单；上线前需要将这些规则安装到实际站点配置并 nginx -t/reload。普通发布脚本不会自动覆盖现有 Nginx 站点文件。本次只在临时测试数据库执行迁移，不执行开发/生产数据库迁移、生产 Nginx reload 或发布；后续发布遵循 DEPLOYMENT.md 的日常快速发布流程。
