# 直播伴侣状态模型

公开类型位于 `lib/companions/types.ts`：`CompanionState = 'active' | 'sleep'`。

- 进入页面为 active，清醒期间始终使用同一张图。
- 连续 30 秒没有交互进入 sleep，沿用原休眠阈值。
- pointermove、pointerdown、keydown、touchstart、scroll、click，以及可见性恢复、focus、bfcache 恢复唤醒并重新计时。
- 页面离开、组件卸载或账号切换清理计时与监听。角色状态不参与 heartbeat、presence、计费、签到或积分反馈。

旧实现是 idle → 点击后 active（对应 work 素材，700ms）→ idle → sleep。现在只有 active ↔ sleep，键盘和鼠标不会触发另一张清醒图。积分、签到和弹幕反馈保持各自组件，不属于角色主状态。

## 审计范围

前端入口为 `app/companion/page.tsx`、`companion-experience.tsx` 和开发预览 `companion-demo.tsx`。角色状态由 `use-cow-companion.ts` 管理；`companion-cow.tsx` 使用相同尺寸、anchor、阴影及主题 CSS，预载两张图，加载失败沿用默认套图回退。

Catalog 经 `lib/companions/catalog.ts` / `schema.ts` 读取，商店和 Manage 只接收规范化数据。素材上传与文件读取分别经 `/api/manage/companions/assets` 和 `/api/companion-assets/[id]/[file]`，均复用 `lib/companions/assets.ts`。

已检查 `lib/companion`、`lib/companions`、`app/api/v1/companion` 及 SQL 035～037：数据库保存 session、陪伴时长、积分、ownership 和 selected companion ID，没有保存角色视觉状态或素材用途。heartbeat 的 liveStatus / companionActive 表示直播与计费资格，和视觉 active/sleep 独立，因此不改这些字段或 session 核心流程，也无需数据库 migration。

## Catalog 与素材兼容

新建/编辑商品的标准字段：

```json
{
  "assets": {
    "store": "/api/companion-assets/example/store-<hash>.webp",
    "active": "/api/companion-assets/example/active-<hash>.webp",
    "sleep": "/api/companion-assets/example/sleep-<hash>.webp"
  }
}
```

逻辑用途对应 store.webp / active.webp / sleep.webp。继续使用已有持久目录 `assets/<id>/<用途>-<hash>.webp`，无需移动图片，替换后 URL 自带内容版本。

读取旧 Catalog 时，在 `schema.ts` 中按非空 `active → work` 归一化清醒图，work 仅表示旧 Catalog 中的清醒素材字段。idle 图片不再用于清醒舞台；只有 idle 的历史商品使用内置 active.png，仍可读取。若此前 active 字段指向 idle 图片，也会忽略该临时映射并选择 work 或内置 active.png。store、sleep、可选 storeDetail 原样保留，输出不包含 idle/work 键。完整性按 store/active/sleep 校验，旧商品不因缺少 active 字段下架。新格式直接使用 active；新建/编辑仍拒绝旧字段。

默认牛崽 active 使用现有 `/companion/cow/active.png?v=3`，sleep 使用原 `/companion/cow/sleep.png?v=3`。idle/work hash WebP 和所有原 PNG 都保留；active 用途校验仅允许 active 或旧 work 文件，idle 文件只保留历史读取。store/sleep 仍验证各自用途。两张陪伴图继续要求可解析、alpha 通道与一致画布；商品图尺寸独立。

读取不自动写回管理员 Catalog；Manage 下一次成功保存时，经过原有锁、revision 校验、原子写入输出新格式。未修改本地管理员商品或图片文件。

## Manage 与 API

上传项为 Store（商城商品展示图）、Active（清醒陪伴）、Sleep（长时间无操作睡眠）；预览是商品/陪伴/睡觉。新上传 API 仅接受 store/active/sleep，idle/work 返回 400。新商品写入 Schema 也拒绝 idle/work 字段，旧数据只在读取边界兼容。

商店 GET、购买/装备成功响应及 Manage GET 统一输出规范化 assets；API 路径、购买参数、余额与装备语义不变。现有 API 不接收或返回角色视觉状态字段，因此没有新增状态参数或状态接口。共享 `companionStateSchema` 提供旧状态读取归一化：idle/work → active、sleep → sleep；未知值拒绝。此兼容器不放宽 heartbeat 或购买请求的 strict body。旧客户端若在升级期间仍开着 Manage 表单，需要重新载入后使用新字段保存。

## 保留的 idle / work 引用

- `schema.ts`：旧状态与旧 Catalog 字段归一化、旧图片路径白名单。
- `assets.ts`：旧不可变文件名读取，以及旧 work 文件作为 active 的用途校验；idle 不用于清醒舞台；不允许旧用途上传。
- 默认资源映射、seed Catalog、UI fixture：idle.png 仅作为临时 store 主图；默认清醒图使用 active.png。
- 单元与集成测试：旧数据输入、fallback 优先级、旧路径读取、新上传/新字段拒绝测试。
- `lib/companion/repository.ts`、`lib/companions/repository.ts` 的 work 是事务回调变量，与角色状态无关；未修改交易代码。
- 其他功能的 idle（例如保存状态、弹幕采集状态、油猴 document-idle）和 work/worker 不属于本次范围。

React 的角色状态与预览逻辑不再包含 idle/work 分支。历史图片未删除、重命名、重新编码或重新制作。

## 本轮文件

- `components/companion/use-cow-companion.ts`
- `components/companion/companion-cow.tsx`
- `components/companion/companion-experience.tsx`
- `components/companion/companion-demo.tsx`
- `components/companion/companion-store.tsx`
- `components/companion/companion-manager.tsx`
- `lib/companions/types.ts`
- `lib/companions/schema.ts`
- `lib/companions/catalog.ts`
- `lib/companions/assets.ts`
- `data/companions/catalog.json`
- `scripts/check-companion-ui.mjs`
- `scripts/check-companion-store-ui.mjs`
- `scripts/check-companion-theme-ui.mjs`
- `tests/companion-store-catalog.test.ts`
- `tests/companion.integration.test.ts`
- `docs/code-map.md`
- `docs/companions/STORE_V1.md`
- `docs/companions/STATE_MODEL.md`

本次续改前已有上述两状态改造，以及 `app/manage/companions/manager.css`、`app/manage/companions/page.tsx` 和 `companion-manager.tsx` 的管理页 UI 修改；均保留。前两份没有在本次继续改动。

## 本次复核

在已有未提交的两状态改造基础上继续收敛；保留管理页 UI 改动。按用户最新要求取消 idle 清醒图复用，使用 active 或旧 work 清醒图，并保留旧 Catalog 可读性，并扩展公共/Manage/购买/装备响应的兼容测试。本次执行结果如下。

未提交 commit，未部署，未改数据库、积分、ownership、装备语义、heartbeat 或核心 session 计时。未改运行时管理员 Catalog 或原图片文件。

## 本次实际续改文件（12 个）

- `lib/companions/types.ts`
- `lib/companions/schema.ts`
- `lib/companions/assets.ts`
- `data/companions/catalog.json`
- `components/companion/companion-demo.tsx`
- `scripts/check-companion-ui.mjs`
- `scripts/check-companion-store-ui.mjs`
- `tests/companion-store-catalog.test.ts`
- `tests/companion.integration.test.ts`
- `docs/code-map.md`
- `docs/companions/STORE_V1.md`
- `docs/companions/STATE_MODEL.md`

## 本次验证结果

- 相关 Vitest 六个文件共 137 项全部通过：Catalog、真实 PostgreSQL integration、browser-client、accounting、部署配置、Nginx。包含旧状态归一化与无效输入拒绝，Catalog 的 active/work 清醒图优先级与 idle-only 默认 active 图回退，只有 idle 或只有 work 的历史商品仍可售，旧文件发布校验/读取，新用途上传、旧用途拒绝，以及公共/Manage/购买/装备响应的统一素材字段。
- `test:companion-ui` 通过：默认 active，30 秒无操作休眠，pointer/keyboard/touch/scroll/click/visibility 唤醒，持续操作不更换清醒图，稳定画布，账号失效与重新登录、bfcache、原会话与积分展示回归。
- `test:companion-store-ui` 通过：两种主题、280/360/400px、商品/陪伴/睡觉预览、购买确认与装备、Manage 仅 Store/Active/Sleep 三项上传。
- `test:companion-theme-ui` 通过：首屏主题、持久化、跨标签同步、键盘焦点、减少动态效果及存储不可用回退。
- `npm run typecheck`、全仓 `npm run lint`、`git diff --check` 通过。
- `ALLOW_MISSING_AUDIO_FILES=true NEXT_PUBLIC_SITE_URL=https://niu123.net BETTER_AUTH_URL=https://niu123.net npm run build` 通过，包含内容校验、路由类型生成、TypeScript 和生产构建。缺音频选项仅用于此工作树不包含的忽略音频。
- 浏览器验证使用 Webpack 开发服务：该工作树 node_modules 是外部软链接，Turbopack 无法解析；这是预览环境限制，无需修改项目配置。沙箱限制导致首次 Chromium/网络连接失败后，在允许的环境中重跑通过。
- 最后全局搜索 idle/work，角色组件、页面和 API 业务目录没有旧主状态分支；保留项见上文。搜索记录在 `/tmp/niuren-companion-legacy-audit.txt`（排除依赖、生成产物及静态第三方打包脚本）。
- 运行时管理员 Catalog、原图片、SQL、交易服务、ownership、selected ID、积分、heartbeat 和 session 核心计时没有改动。主工作树 `/home/lx/niuren` 仍干净。未提交、未部署。

最新素材选择：主状态始终只有 active/sleep。清醒舞台使用 active 图片；work 仅是旧清醒素材字段，idle 图片不再作为清醒图。只有 idle 的历史商品回退默认 active 图；原文件与 store 商品图保留。

本次取消 idle 图复用后的验证：Catalog 与真实 PostgreSQL/API 两个测试文件共 82 项通过；TypeScript、全仓 lint、diff 格式检查通过。浏览器验证实际加载 active.png/sleep.png、持续操作同图、30 秒休眠与键盘唤醒；读取真实本地 Catalog 的两个商品，确认没有 idle 清醒图或旧状态素材字段。沿用已有原图，没有修改数据库、提交或部署。
