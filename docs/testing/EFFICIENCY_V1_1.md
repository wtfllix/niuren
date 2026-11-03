# Agent 测试效率治理 V1.1

## 适用工作树

目标脚本属于 `feat/brand-header-music`，本机工作树是 `.local/worktrees/brand-header-music`；主工作树尚未包含 Brand V1 页面。请在品牌工作树执行命令，不要向主工作树的 3000 服务运行品牌断言。

主工作树已有 V1 Preflight；本分支直接复用其实现与回归测试，未重新设计框架。`brand-run.mjs` 只添加品牌测试计划、就绪检查、浏览器复用和计时，不更改 V1 的权限/环境检查逻辑。

## 命令与预算

```bash
# 迭代默认：6 个渲染单元 + 代表性交互，无常规截图
QUICK=1 npm run test:brand-mobile-layout
QUICK=1 npm run test:brand-multipage-ui

# 影响范围替换；结果明确标记为 targeted
QUICK=1 ROUTES=stats WIDTHS=390 CHECKS=layout npm run test:brand-mobile-layout
ROUTES=ranking WIDTHS=390 CHECKS=layout npm run test:brand-multipage-ui
CHECKS=interaction WIDTHS=390 npm run test:brand-multipage-ui

# 冻结后最终验收：每套原则上一轮
PHASE=after npm run test:brand-mobile-layout
npm run test:brand-multipage-ui

# 明确的历史布局采样模式，不能报告为完成态验收
PHASE=before npm run test:brand-mobile-layout
```

- `HOME_REVIEW_URL` 覆盖本机 origin，默认 `http://127.0.0.1:3100`，不强制改变其他测试端口。
- QUICK 默认视口为 `390,1440`，路由为 `home,danmu,ranking`。`ROUTES` 使用路由名称；名字来自 `brand-contracts.mjs`。`WIDTHS` 只能选择原完整矩阵包含的宽度，重复或无效输入立即失败。
- `CHECKS` 可选择 `layout,interaction,account,reduced,isolation`；后面三项是 multipage 的专项，移动布局脚本只有 layout/interaction。QUICK 默认只跑 layout/interaction。任意显式筛选均标为 targeted，不能声称完整回归通过。
- `DIAGNOSTIC_SCREENSHOTS=1` 允许失败时截诊断图；QUICK 永不生成常规 before/after 截图。完整视觉对照保留原路径，不删除已有基准。
- QUICK 的 15–20 秒是性能目标，冷编译、字体/素材加载和机器负载均可能增加耗时；不得以删断言、吞错误或改设计阈值实现目标。
- 不自动重试，计时中的 retries 固定反映本次运行的零自动重试；Agent 手动再次执行是另一次运行，历史失败由终端日志记录；后续每轮还追加写入 `runs.jsonl`，不会因覆盖最近一次 timing 文件而丢失。

## 覆盖与隔离

| 模式 | 移动布局 | multipage |
| --- | --- | --- |
| QUICK 默认 | 3 路由 × 2 视口；390/1440 菜单 Escape/焦点/移动滚动锁 | 3 路由 × 2 视口；桌面 hover/键盘、移动关闭/滚动锁、弹幕→排行榜→首页导航及 Header 持续挂载 |
| 完整默认 | 原 4 路由 × 7 视口；390/320 独立菜单测试；56 张页面/Header 截图 | 原 14 路由 × 5 视口；26 张 before、70 张 after 矩阵图；原交互/账号 6 张截图；登录/游客、reduced-motion、4 个独立页面隔离专项 |

原有高度预算不变：移动布局沿用 320=190、375/390/430=176、768/1024=142、1440=88；multipage 沿用 320=190、390=170、768/1024=136、1440=88。依据是移动 V2 文档的 Header 组成和设计预算，不根据本次运行结果调整。

同一视口的纯渲染矩阵复用 Context/Page，每次整页导航前清 Cookie、localStorage、sessionStorage 并移开鼠标。浏览器路由拦截同时禁用 HTTP 缓存；fixture 初始化脚本在新文档重新运行，before 阶段移除的品牌属性由下个新文档恢复。登录/游客、菜单导航、reduced-motion、独立页面仍使用各自 Context，避免身份与媒体偏好互相污染。

## 稳定性处理

1. 不使用通用 `networkidle` 或 1400/2500ms sleep。就绪状态包括社区入口出现、访客人数为 fixture 的 `1,234`、账号入口完成身份渲染、首页签到状态完成、字体/Logo 加载。社区入口由导航自身 effect 驱动，因此不能仅有 SSR DOM 就触发菜单操作。
2. 桌面只用 hover 展开；关闭后移开鼠标再进行键盘或下一轮 hover，避免 hover 展开后 click 反向关闭。移动用 click，并断言滚动锁、关闭及焦点恢复。
3. VisitorBanner 必须完成 fixture 渲染后才测量高度；保留全部原设计上限，不新增精确高度等式。
4. 页面加载后检查 HTTP、路由、错误页面和品牌契约；每个单元断言通过才截图。重用页面的浏览器异常和 hydration 错误不会被清空。跨路由同时检查当前导航、Header 节点标记和访客请求数。
5. 冻结期间不要编辑业务文件或触发 HMR。若出现 HMR/缓存不一致，先用相同路由/视口和新的测试 Context 定向复现；不要重跑完整矩阵。V1.1 验证的是当前稳定开发服务，不声称覆盖了所有人工编辑触发的 HMR 时序。

## 服务与生产 E2E 评估

本轮 3100 返回 Brand V1 页面；只读进程核对确认 Next 开发进程工作目录属于品牌工作树，因此复用，没有重启或另建 Next 服务。每次测试仍执行服务契约预检，端口连通但品牌主题契约不符立即失败；同主题的其他工作树还需用进程工作目录核对。不要终止未知监听者。

最终 E2E 可使用 `npm run build` 后 `npm run start -- --hostname 127.0.0.1 --port 3100`，能避开 HMR 和运行期编译；必须先协调本工作树现有服务，顺序执行，不能把旧 `.next/BUILD_ID` 当作当前源码已构建的证明。虽然当前 Next 文档说明开发输出位于 `.next/dev`，项目的类型生成和其他产物仍应避免并发争用。生产模式不能替代开发模式的 hydration/HMR 专项，且部分开发预览在生产模式不可用。

本轮未重新构建：目标是测试基础设施且已有适用服务，构建会引入无必要的额外开销。未运行其他业务完整 E2E。

## 耗时与失败日志

每轮输出单行 JSON，同时保存：

- `artifacts/brand-mobile-v2/{quick,full,targeted}-timing.json`
- `artifacts/brand-multipage/{quick,full,targeted}-timing.json`
- 对应目录 `runs.jsonl` 持续追加每轮记录；`results.json` / `targeted-results.json` 分开，失败也保存已完成部分。

字段包括 preflightMs、serviceReuseMs、serviceStartMs、browserStartMs、pageMs、screenshotMs、cleanupMs、totalMs、failures、retries、screenshots、逐单元耗时和 scope。复用服务时 serviceStartMs=0，复用探针时间归入 serviceReuseMs。总时间从进程启动计到浏览器清理结束；模块加载和未分类的框架开销仍包含在总时间中。页面时间剔除常规截图开销。

首次 QUICK 在 `ranking-390` 约 2.6 秒即报告新加的通用 h1 假设错误，未生成截图；排行榜实际由 `.ranking-board` 渲染，已改为匹配真实页面结构。之后先单独验证 ranking-390（约 0.7 秒），再验证 Smoke。这里修正的是新测试假设，没有改业务页面或原布局预算。

完整移动矩阵首次运行在最后菜单阶段因本轮抽取时遗漏 `assert` 导入而失败；28 个布局单元及 56 张截图已完成。补齐导入后只跑 390/320 菜单（约 1.6 秒）通过，未重跑完整矩阵。不能将这次首次失败描述为单轮完整回归通过。

完整 multipage 一轮通过：70 个渲染单元、全部原交互/身份/隔离专项、102 张截图，总计 74.3 秒（页面约 60.1 秒、截图约 13.6 秒）。完整移动首次执行 28.2 秒，加菜单定向 1.6 秒；两项是分段验证。最终 QUICK 耗时见本轮交付记录。新增字体等待保留 15 秒有界状态检查，不再吞字体等待失败；失败的部分度量也在 finally 中保存，定向结果使用独立文件名。

历史“约 47 分钟”是整个开发任务耗时，不能与单轮测试时间直接计算加速比。

最终版本的 QUICK：移动布局 9.741 秒、multipage 8.403 秒，均为 6 个渲染单元加相关交互，0 张常规截图、0 失败、0 自动重试。相关单元测试 2 文件共 41 项全部通过；本轮新增/修改测试 JS 的 ESLint 无错误或警告，两个工作树的 `git diff --check` 通过。未执行无关业务完整回归、未提交或部署。
