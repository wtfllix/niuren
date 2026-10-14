# 三千牛棚 · 直播伴侣公仔商店 V1

## 审计与复用

开始时 `git status --short` 和 `git diff --stat` 均为空。本次开发未执行生产部署。

| 范围 | 已有实现 | V1 使用方式 |
| --- | --- | --- |
| 直播伴侣 | `components/companion/companion-experience.tsx`、`companion-cow.tsx`、`use-cow-companion.ts` | 保留状态判断；只替换选中公仔的素材，正式舞台供商店与 Manage 预览复用 |
| 陪伴积分 | `lib/companion/repository.ts`、`accounting.ts`；`user_companion_stats.available_points` | 购买与现有心跳锁定同一用户 stats 行，直接消费已有余额，不改变累计获得积分 |
| 积分流水 | `companion_points_ledger` | `type=spend`、`source=companion_purchase`，metadata 存公仔 ID、名称和真实价格 |
| 用户鉴权 | `accountSession` / `requireAccount`、Better Auth | 匿名浏览，购买与装备必须登录；事务内重新校验 session、封禁和有效期，并复用账号生命周期锁 |
| 管理鉴权 | `/manage`、`ManageNav`、`getCommentAdminIdentity` | 原有 shell 与 Cloudflare Access 身份校验；开发模式沿用原有本地管理员策略 |
| PostgreSQL | `DatabaseRepository`、`getDatabasePool`、递增 SQL migration | 新增 037；ownership 用 PostgreSQL，selected 字段扩展已有 companion stats 用户行（没有现成 companion preferences 表） |
| 图片存储 | `lib/local-image-storage.ts` 写 `public/`；生产 Web 只读文件系统 | 现有方案不适于线上持久上传；公仔 JSON 和图片放新持久卷，通过受限 raster Route Handler 提供读取 |
| Schema / 图片解析 | 项目已有 Zod、Sharp | 无新增依赖 |

## 前台与 API

商店位于现有 `/companion` 内，保留最大 400px 窄栏；顶部状态卡右上角共用操作区，按 ShoppingBag → 主题按钮排列；两者均为 30px 点击区域、16px 图标与 1.7px 线宽，间距 3px，使用次级文字色与透明背景，hover 显示淡圆形背景。ShoppingBag 的 title / aria-label 为“公仔商店”。公仔舞台不放操作入口，保留原尺寸与状态逻辑。商店打开期间不卸载陪伴会话。开发免登录演示 `?preview=1` 也提供同一入口，初始不启动真实会话或请求 API，点击商店后才读取 Catalog；返回保留原预览。

推荐、动态分类、我的使用两列 Grid；商品卡只展示商品图、名称、价格或 ownership 状态。详情默认“商品”，可切换工作、发呆、睡觉。购买必须通过二次确认；已拥有可装备，刷新保持。已归档购买品仍在“我的”显示并可装备。默认牛崽在读取用户资产和所有写入操作时保证 ownership。

| API | 方法 | 用途 |
| --- | --- | --- |
| `/api/v1/companion/store` | GET | categories、可售与已拥有 products、balance、ownership、selected companion；匿名不返回用户资产 |
| `/api/v1/companion/store/purchase` | POST | body 严格只接受 `{ companionId }` |
| `/api/v1/companion/store/equip` | POST | body 严格只接受 `{ companionId }`，验证 ownership |
| `/api/manage/companions` | GET / POST | 管理目录、分类和 50 条一页的购买记录；写入需要 revision |
| `/api/manage/companions/assets` | POST | 管理员 PNG / WebP 上传；formData 为 companionId / key / file |
| `/api/companion-assets/[id]/[file]` | GET / HEAD | 仅允许已规范化的 hash WebP 文件名，返回图片 MIME；禁止路径穿越 |

匿名可直接打开 `/companion?store=1`，查看商品和所有预览；购买时复用邮箱登录对话框。

## Catalog 与素材

种子：`data/companions/catalog.json`、`categories.json`。React 和 API 均不直接 import JSON；服务端统一使用 `lib/companions/catalog.ts`，客户端只接收 API 状态。

商品字段为 `id / name / description / category / tags / price / featured / status / sortOrder / availableFrom / availableUntil / assets`，并使用 `publishedOnce` 保留发布后的 ID 锁。`assets.storeDetail` 为可选预留。草稿可以暂缺素材，published / archived 必须四张齐全。发布时间为含时区 ISO 时间；开始含边界、结束不含边界。

初始正式商品只有免费默认“牛棚牛崽”。默认 `store` 暂用兼容插画，未制作新潮玩公仔商品图。未放入使用相同旧插画却标称新服装的付费商品。新增日常、限定或节日商品应在 Manage 上传同一角色、同一服装主题的四张完整素材再发布；商品图可用独立潮玩展示构图，不使用第三方品牌包装或 Logo。

| 素材 | 初始默认路径 | 后续上传路径 |
| --- | --- | --- |
| store | `/companion/cow/idle.png?v=3`（临时兼容图） | `/api/companion-assets/<id>/store-<sha256>.webp` |
| work | `/companion/cow/active.png?v=3` | `/api/companion-assets/<id>/work-<sha256>.webp` |
| idle | `/companion/cow/idle.png?v=3` | `/api/companion-assets/<id>/idle-<sha256>.webp` |
| sleep | `/companion/cow/sleep.png?v=3` | `/api/companion-assets/<id>/sleep-<sha256>.webp` |

商品卡和“商品”预览只使用 `store`，独立容器没有强制桌面。工作、发呆、睡觉复用正式舞台固定 canvas、图片 anchor、接地阴影和主题 CSS Variables，商城不复制状态判断。

上传仅支持单帧 PNG / WebP，最大 5MB，宽高 256～4096px，检查 MIME 与解析格式，编码为 WebP。store 允许透明或干净非透明背景，不受陪伴图尺寸约束。三张陪伴插画必须带 alpha 通道，发布时检查统一宽高并解码；带 alpha 不代表桌面和人物锚点已校准，管理员需在舞台预览人工确认，规范为底部约 7.5% 桌面基线。不可解析素材不能发布。

运行时目录：本地默认 `.local/companion-store/`，生产 `COMPANION_DATA_DIR=/app/companion-data`，包含 `catalog.json / categories.json / assets/<id>/<用途>-<hash>.webp`。相同 hash 是不可变文件，替换图产生新 URL，旧图保留以避免老页面失效。

Catalog 修改持有共享 PostgreSQL advisory lock（多 Web 进程使用同一锁），读取当前目录、校验 revision、合并本次商品或分类操作、Zod 校验、写随机临时文件、fsync 后 atomic rename。失败不破坏旧文件；过期表单拒绝覆盖新版本。没有物理删除 API；已发布商品只能继续发布或归档，不能改 ID / 退回草稿。分类采用禁用，保留所有引用。

## Migration、事务与幂等

`deploy/postgres/037-companion-store.sql`：

- 创建 `user_companion_ownership(user_id, companion_id, acquired_at, acquisition_type, price_paid)`；主键即 `(user_id, companion_id)` 唯一约束，用户注销级联删除。
- `acquisition_type` 支持 default / purchase / admin。
- 购买记录索引按 acquired_at 倒序。
- 在现有 stats 添加 `selected_companion_id DEFAULT 'default'`。
- 现有 ledger 添加 `metadata JSONB`。
- 为现有用户补入 default ownership；新用户读资产或写购买/装备时幂等补入。

购买持有与 Manage 编辑相同的 catalog advisory lock，在 PostgreSQL `BEGIN` 内：获取生命周期共享锁、校验 session、锁定用户 stats 行、读服务端 Catalog、检查 ownership。已拥有直接返回，不再次扣款，即使此后归档。未拥有时使用数据库时间检查 published、时间窗口和分类启用，取服务端真实价格、校验余额、更新 available_points、插入原有 ledger、插入 ownership（存 price_paid），最后 COMMIT。任何错误 ROLLBACK。

并发与幂等由同一用户 stats 行锁、ownership 唯一约束、原有 ledger 的 `(user_id, source, reference_id)` 唯一约束共同保证。0 积分非默认商品允许免费获取；由于原有 ledger 禁止零金额，不产生扣款流水，以 price_paid=0 的 ownership 记录保留购买。

购买成功后更新客户端余额，并保护它不被购买前已发出的旧心跳响应覆盖；后续心跳继续使用服务端真实余额。装备只写 selected ID，不改变陪伴状态逻辑。

## 容错

Catalog 读取/校验失败时，公开商店返回默认目录并提示不可用，购买不降级扣款。选中项不存在、未拥有或为草稿时回退 default；已归档拥有品不回退。实际舞台任一图片加载失败时整套回退内置默认素材，商品图加载失败显示通用图标占位。Catalog 中的默认素材损坏时同样有内置静态素材兜底。

## 部署与人工配置

修改 `compose.yaml`：初始化挂载 037，Web 配置 `COMPANION_DATA_DIR` 和独立 named volume `companion-store-data:/app/companion-data`。Web 其余文件系统继续只读。Dockerfile 显式复制 seed JSON，创建 UID/GID 1001 可写的卷目录。首次运行只在文件不存在时初始化种子；后续 build / recreate / deploy 不覆盖管理员 JSON 或图。不要删除此 named volume，需把它纳入生产备份。

`deploy/nginx/companion-store-locations.conf` 与模板增加商店读写、管理员写入和图片读取精确边界；上传允许 6m。素材不从宿主机脚本目录直接执行，仅作为 `image/webp` 字节响应。发布脚本在切换 Web 前检查、备份、迁移并核验 037；专用安装器备份现有 Nginx 配置，保留域名/证书，避免模板 inline 规则重复，`nginx -t` 失败恢复原配置。默认卷不参与 rsync，不会被音频同步或 seed 更新覆盖。

上线前人工事项：

1. 现有 Cloudflare Access application 覆盖 `/manage/companions` 和 `/api/manage/companions*`，使用同一管理员邮箱白名单；服务端也会验证 JWT。
2. 首次发布后确认 volume 根目录对 UID/GID 1001 可写，上传一个测试商品并在重启 / recreate 后读取；本轮未操作生产 VPS 或真实 Docker recreate。
3. 在 Manage 制作并上传默认的独立潮玩 store 主图，以及要上架的非默认角色四张素材；检查角色一致性与三状态锚点。
4. 确认生产 Catalog/图片卷和 PostgreSQL 纳入备份。不使用 `docker compose down -v` 删除资产。

## 验证

自动测试覆盖用户要求的 22 项：schema / 素材必填、状态与时间、featured / 分类排序、购买成功 / 积分不足 / 并发重复 / 两类写失败回滚、归档装备 / 未拥有拒绝、默认可用 / selected fallback、Manage 缺图发布 / 已发布 ID 锁 / 原子写失败、管理鉴权与匿名购买拒绝。

- 全仓：84 个测试文件，862 passed、1 skipped（共 863）；本地真实 PostgreSQL integration 包括购买事务和故障注入回滚。
- `npm run typecheck`、`npm run lint` 通过。
- `ALLOW_MISSING_AUDIO_FILES=true NEXT_PUBLIC_SITE_URL=https://niu123.net BETTER_AUTH_URL=https://niu123.net npm run build` 通过，standalone 路由产物包括全部新增 API 和 Manage 页面。
- `ALLOW_MISSING_AUDIO_FILES=true npm run verify:content` 通过。工作树不包含忽略的生产音频，因此预览使用项目现有缺音频选项。
- `npm run test:companion-store-ui`：亮暗主题 × 280/360/400px；固定商店入口、固定预览、二次确认、取消、购买、我的、装备、归档、刷新、匿名登录和 Manage 素材分组预览通过。UI 使用 mock 商品/接口验证交互，数据库正确性单独由真实 PostgreSQL 测试验证。
- 截图输出 `/tmp/niuren-companion-store-ui/`；付费角色在 UI fixture 中使用默认图，仅为测试数据，不写正式 Catalog。
- 原直播伴侣 `test:companion-ui` 和 `test:companion-theme-ui` 通过，窄栏尺寸、状态切换、积分动画与主题行为保持。
- 真实 Nginx 配置、HTTP 方法与缓存边界测试通过；安装器的新装 inline 去重、现有站点保留证书和失败回滚测试通过。
- `bash -n scripts/deploy-remote.sh`、Nginx 安装器 Python 语法检查、`git diff --check` 通过。

## 文件归属

- 前台：`app/companion/{page.tsx,companion.css}`；`components/companion/{companion-experience,companion-cow,companion-store,companion-product-image,use-companion}.tsx`（hook 文件扩展名为 `.ts`）；`lib/companion/browser-client.ts`。
- 商店服务：`lib/companions/{types,schema,catalog,assets,http,manage,repository,service}.ts`；`data/companions/{catalog,categories}.json`。
- API：`app/api/v1/companion/store/**`；`app/api/manage/companions/**`；`app/api/companion-assets/[id]/[file]/route.ts`。
- Manage：`components/manage-nav.tsx`；`components/companion/companion-manager.tsx`；`app/manage/companions/{page.tsx,manager.css}`。
- 数据与部署：037 SQL、`Dockerfile`、`compose.yaml`、Nginx template / snippet / installer、`scripts/deploy-remote.sh`。
- 测试与文档：store catalog / deploy tests、companion integration / browser client / nginx tests、store UI script、原 UI fixture、`package.json`、`docs/code-map.md`、本文件。

### 完整修改文件清单

- `Dockerfile`
- `app/api/companion-assets/[id]/[file]/route.ts`
- `app/api/manage/companions/assets/route.ts`
- `app/api/manage/companions/route.ts`
- `app/api/v1/companion/store/equip/route.ts`
- `app/api/v1/companion/store/purchase/route.ts`
- `app/api/v1/companion/store/route.ts`
- `app/companion/companion.css`
- `app/companion/page.tsx`
- `app/manage/companions/manager.css`
- `app/manage/companions/page.tsx`
- `components/companion/companion-cow.tsx`
- `components/companion/companion-demo.tsx`
- `components/companion/companion-experience.tsx`
- `components/companion/companion-manager.tsx`
- `components/companion/companion-product-image.tsx`
- `components/companion/companion-profile.tsx`
- `components/companion/companion-store.tsx`
- `components/companion/use-companion.ts`
- `components/manage-nav.tsx`
- `compose.yaml`
- `data/companions/catalog.json`
- `data/companions/categories.json`
- `deploy/nginx/companion-store-locations.conf`
- `deploy/nginx/install-companion-store-locations.py`
- `deploy/nginx/niuren.conf.example`
- `deploy/postgres/037-companion-store.sql`
- `docs/code-map.md`
- `docs/companions/STORE_V1.md`
- `lib/companion/browser-client.ts`
- `lib/companions/assets.ts`
- `lib/companions/catalog.ts`
- `lib/companions/http.ts`
- `lib/companions/manage.ts`
- `lib/companions/repository.ts`
- `lib/companions/schema.ts`
- `lib/companions/service.ts`
- `lib/companions/types.ts`
- `package.json`
- `scripts/check-companion-store-ui.mjs`
- `scripts/check-companion-ui.mjs`
- `scripts/deploy-remote.sh`
- `tests/companion-browser-client.test.ts`
- `tests/companion-nginx.test.ts`
- `tests/companion-store-catalog.test.ts`
- `tests/companion-store-deploy.test.ts`
- `tests/companion.integration.test.ts`
