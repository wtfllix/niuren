# Repository workflow

## Release and deployment

When the user asks to publish or deploy this project, read and follow `DEPLOYMENT.md` section “0. 日常快速发布”. Do not rediscover the VPS or reconstruct the release procedure.

- The private SSH target is stored locally in `.deploy-target`; never commit or print its value in public documentation.
- Commit the intended release first, then run `./scripts/deploy-remote.sh`.
- The script owns release checks, pushing `main`, waiting for GitHub Actions/GHCR, incremental audio sync, exact-SHA VPS deployment, rollback, and health checks.
- Do not delete VPS audio during the pre-deploy sync. Keep the current and previous Web images available for rollback when cleaning disk space.

## Audio and video maintenance

Before changing audio/video uploads, references, delivery routes, or synchronization, read `docs/MEDIA_MAINTENANCE.md`. Shared OSS, edge, and video-preset configuration lives in `data/media-storage.json`.

- `content/music.json` and `content/home-moments.json` define the media inventory; local finished files are the upload source.
- Standard deployment runs `npm run media:release` before pushing: upload missing OSS objects, then verify both edges. Do not skip this gate or silently fall back to a manual upload workflow.
- Use a new filename for changed content. Never overwrite or delete historical OSS objects during routine sync; preserve rollback assets.
- OSS credentials belong only in the release computer's ignored `.env.media.local`, never in Git, public variables, the Web image, or messages.

## Repository Navigation

### Locate before search

Before changing an existing feature, decide which feature owns the behavior, then read `docs/code-map.md`. Open the mapped page/component first, follow its imports and API calls, and search only within that feature's directories when needed. Expand to `app/`, `components/`, and `lib/` only if the scoped map does not explain the behavior. Repository-wide search is a fallback, never the default discovery step.

### UI changes

For visible changes such as copy, buttons, QR codes, typography, spacing, cards, stamps, hero content, or user information:

1. Use the code map to find the owning component.
2. Open the component and locate the JSX.
3. Inspect adjacent `className` values.
4. Follow the relevant CSS/style file.

Do not begin with `find .` or broad keyword searches when the owning component is already mapped.

### Scoped search

Prefer `rg` with the smallest useful scope. Typical scopes are:

- Frontend: `rg "<term>" app components`
- API and server logic: `rg "<term>" app/api lib`
- Styles: `rg "<term>" app components --glob "*.css" --glob "*.tsx"`

Do not search `node_modules` or build output, and do not repeat broad searches for the same term without new evidence.

### Known location first

When `docs/code-map.md` records the page, component, style, API, or database owner, open those paths directly. Re-scan only when the map is stale, a file/import moved, the task crosses into an unmapped module, or the mapped relationship cannot explain the current implementation.

### Maintaining the code map

During normal development, update `docs/code-map.md` only when a stable navigation relationship changes: a major feature file changes, an important page or API is added, a component moves, ownership of CSS/API/database logic changes, or an existing map entry is wrong. Do not update it for ordinary small edits or transient implementation details.

## Agent 测试与验证规范

### 1. 基本原则

采用按风险分级的测试策略，避免开发过程中频繁执行耗时的 Playwright 测试。

优先使用成本最低且足以验证本次修改的测试方式。

不得为了节约时间而忽略关键功能验证。

- 执行测试前，先阅读 `TESTING.md` 中对应入口的说明，优先使用 `package.json` 中已有的测试命令。
- 不得猜测测试参数、环境变量名和端口；禁止向 Vitest 传递 Jest 专属参数，例如 `--runInBand`。
- 环境变量缺失时，定位正确配置来源，确认测试进程与服务进程已加载；不得使用虚构值绕过检查。脚本中明确隔离的测试 fixture 不属于真实配置的替代值。
- 已知错误优先查询 `docs/testing/KNOWN_ISSUES.md`。同一个环境问题再次发生时，优先修复可复用的测试机制。

### 2. 测试等级

**L1：快速验证（默认）**

适用于 CSS、文案、样式、布局及不改变行为的局部修改。

- 优先执行相关 TypeScript、ESLint、单元测试。
- 默认不启动 Playwright。
- 不运行完整 E2E 测试。
- 不进行无必要的浏览器截图。

**L2：定向浏览器验证**

适用于交互、弹窗、导航、状态切换及响应式行为修改。

- 仅验证受影响的页面与功能。
- 默认使用 Chromium。
- 优先复用已有开发服务器。
- 尽可能复用有效的测试登录状态。
- 优先执行已有测试脚本，减少 Agent 逐步操作浏览器。
- 必要时进行关键页面截图。

**L3：完整回归验证**

适用于认证、权限、购买、积分、数据库迁移、跨模块修改，以及部署前的重要检查。

- 执行相关集成测试及 E2E 回归。
- 不得通过跳过失败测试完成验证。
- 不得直接在生产环境执行具有副作用的测试。

### 3. Playwright 使用约束

- 禁止每次修改文件后自动运行完整 Playwright。
- 同一任务的连续修改应合并验证。
- 禁止无理由地反复启动 Next.js 开发服务器。
- 避免使用固定 sleep 或 networkidle 作为通用等待策略。
- 优先使用元素状态断言。
- 默认不生成无必要的截图、视频和 Trace。
- 测试失败时先定位失败原因，避免盲目重跑完整套件。
- 不得随意增加超时来掩盖性能或同步问题。
- 遇到 `listen EPERM` 或浏览器系统权限拒绝，先判断执行环境并按权限规则处理，不得反复修改业务代码或盲目重试。
- 浏览器测试失败时，首先检查服务状态、HTTP 响应和测试登录身份，按前述超时约束处理身份或启动问题。

### 4. Agent 浏览器操作约束

使用 Playwright MCP 或其他浏览器自动化工具时：

- 优先执行现有自动化测试脚本。
- 避免重复打开相同页面。
- 避免对相同页面反复获取完整快照。
- 不要为每一次微小 CSS 修改截图。
- 优先批量完成修改，再集中验证。
- 浏览器自动化只在确实需要验证真实页面行为时使用。

### 5. 任务交付

每次完成任务时，简要说明：

- 已执行的检查及结果。
- 是否执行 Playwright。
- 如果未执行，说明原因。
- 存在的未验证风险。

不得将未执行的测试描述为已通过。

### 6. 测试预算与停止条件

- 开发迭代默认执行 L1 或 Smoke；普通 CSS、文案、局部布局不得自动触发完整 multipage 回归，连续修改合并验证。
- 功能冻结后运行受影响页面的定向浏览器测试；布局变化优先边界视口与代表性页面，可按实际影响范围替换 QUICK 路由。
- 最终验收原则上每个完整套件只执行一轮；失败后先运行失败用例或最小复现集合，修复后优先定向验证。确需再次全量执行时，先说明新修改/覆盖风险等具体原因。
- 完整测试通过且没有新的相关修改时停止重跑；已验证的无关模块不因局部样式修改自动重测。
- 环境权限没有变化时，不重复相同的失败启动命令。先核对端口监听者与工作树，复用适用服务；保留隔离测试的专用/动态端口。
- 测试按“页面加载 → 可观察的 hydration/业务就绪状态 → 关键断言 → 必要截图”执行；不能仅以 DOM 存在认定可交互，也不能先跑完整截图矩阵再统一断言。
- QUICK 默认不生成常规截图；完整验收保留必要视觉对照。单个失败应输出页面、视口和错误，不通过扩大超时或调整设计阈值获取通过。
- 关键入口记录 Preflight、服务启动/复用、页面验证、截图、清理、总墙钟耗时及失败/重试次数；结果必须区分 Smoke、定向通过、完整回归通过。
- 同一工作树的开发服务和构建按 TESTING.md 协调，不并发争用 .next/生成类型。最终 E2E 可评估 build + start，但生产模式不能替代 HMR 针对性验证。
- 测试预算不是跳过关键风险验证的理由；超过 QUICK 15–20 秒目标时报告瓶颈，不删除必要断言来凑时间。

### 7. 每轮开发结束后保留本地开发服务

- 每轮开发完成后，先等同一工作树的构建、类型生成和隔离测试结束，再检查当前工作树是否已有可用的 Next.js 开发服务。核对监听进程所属的工作树，并用本地 HTTP 请求确认服务可访问。已有可用服务就复用。
- 如果当前工作树没有开发服务，按 `TESTING.md` 的日常启动与配置约定，在仓库根目录运行 `npm run dev -- --hostname 127.0.0.1`。优先使用日常开发端口 3000。若端口被其他进程占用，保留该进程并明确指定可用端口。
- 等待服务就绪并确认实际 URL 可访问，交付后保持服务运行。在最终回复中给出预览地址并注明复用或新启动。如果启动失败，按 `docs/testing/KNOWN_ISSUES.md` 排查，并报告仍未解决的阻塞。此项使用 HTTP 检查即可。

<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
