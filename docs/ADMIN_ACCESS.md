# 站内管理员权限

线上管理页面与 API 统一使用站内邮箱登录会话和 `auth_users.role`。角色为 `user`（默认）或 `admin`，仅已验证邮箱、未封禁、会话未过期的管理员能够访问。每次管理请求查询数据库中的当前角色；撤权立即影响后续请求。个人资料、注册接口不能写入角色。

`/account` 的管理员账号显示“管理后台”入口，直接进入 `/manage/comments`；普通用户不显示入口，直接访问管理页面或 API 也会被拒绝。本地 JSON 内容维护仍只在开发环境开放。主播工作台继续使用独立密码。

## 首次切换

1. 确保预定管理员已通过站内邮箱验证码注册，生产 `AUTH_ENABLED=true` 且邮箱投递可用。
2. 发布会在切换 Web 镜像前备份数据库并应用 `041-account-admin-roles.sql`，现有账号默认都是普通用户；不会根据旧 Cloudflare 邮箱名单自动授予权限。
3. 在拥有数据库访问权限的发布电脑上运行以下工具，为指定的现有账号授权（邮箱或用户 ID 均可）。不要把数据库凭据写进命令参数或版本库。

```sh
node --env-file=.env.local scripts/set-account-role.mjs '账号邮箱或用户ID' admin '操作人标识'
```

VPS 可在项目目录复用 Web 容器的数据库环境执行，不需要在宿主机安装 Node：

```sh
docker compose exec -T web node --input-type=module - '账号邮箱或用户ID' admin '操作人标识' < scripts/set-account-role.mjs
```

4. 保留现有 Access 策略，验证站内管理员登录后可读写后台、普通用户与未登录用户不能访问。确认后再移除管理页面及管理 API 的 Cloudflare Access 策略，避免管理员仍被额外的登录页拦截。CDN、WAF、防火墙保持原有配置。

迁移与授权均可重复执行；授权工具不创建用户，拒绝封禁或邮箱未验证账号，并写入 `auth_audit_events` 的 `set-role` 审计。撤权时将命令中的 `admin` 改为 `user`；工具拒绝撤销最后一个可用管理员。封禁与删号是独立操作，操作管理员账号时应先确认另有可用管理员。

代码不再依赖 `CF_ACCESS_TEAM_DOMAIN`、`CF_ACCESS_AUD`、`COMMENT_ADMIN_EMAILS`，Compose 暂时透传旧环境变量以支持旧镜像回滚，回滚窗口结束后可移除；Access 请求头不能替代站内会话。回滚到旧镜像需要保留或恢复旧 Access 策略和环境变量，041 新增字段不会影响旧代码。
