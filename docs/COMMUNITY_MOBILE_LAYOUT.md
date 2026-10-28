# 社区悬浮刷新控件与 iOS 安全区

维护入口是 `deploy/community/brand/apply.mjs`、`brand/mobile-layout.css` 和 `scripts/prepare-community.mjs`。生成的 Vue 源码位于 `.local/community/source/vue3-project/`，不要只修改生成目录。

实际组件是 `src/views/explore/components/FloatingBtn.vue`，通过 `ExplorePageTemplate.vue` 渲染在探索页中。它包含只看图文、回到顶部、刷新三个操作及向左显示的 tooltip，没有展开式菜单。底部导航来自 `src/views/layout/components/LayoutFooter.vue`；源码/版权链接由准备脚本写入 `index.html`。

## 根因与修复范围

原悬浮组使用 `position: fixed; bottom: 60px`，导航的实际外部高度为 `48px + safe-area-inset-bottom`。安全区为 34px 时导航占 82px，原控件会向导航内重叠 22px。两者的 z-index 均为 999，导航在后渲染，可遮挡刷新按钮。原源码链接距底部仅 4px，也未避让安全区。

新增共用的 `--community-bottom-nav-height: 48px` 与 `--community-safe-area-bottom: env(safe-area-inset-bottom, 0px)`。导航保留 48px 内容高度，明确 `box-sizing: content-box`，安全区只计入一次。960px 及以下，悬浮组 bottom 改为“导航高度 + 安全区 + 16px”，右侧避让横屏安全区；桌面仍保持原来的 bottom 60px / right 12px。

手机 tooltip 限制在视口宽度内并允许换行，保留原有交互及图标。版权/源码链接在存在移动导航时放在导航上方左侧，并为右侧刷新按钮留出空间；无移动导航的页面保留原定位，仅避让系统安全区。作者 `XiaoShiLiu / ZTMYO`、`AGPL-3.0` 和 `/source.tar.gz` 均保留。

祖先链包含 overflow-x:hidden 和 min-height:100vh，但未发现祖先 transform/filter/perspective 造成 fixed 包含块变化；频道栏的 transform 是兄弟元素上的定位，不影响该控件。本次不改祖先布局、vh 策略、业务脚本、模板或 z-index，也不改发布入口。

## 验证

执行 `node scripts/check-community-mobile-layout.mjs`（先准备社区源码并在其 Vue 目录执行 `npm ci`）。可设置 `COMMUNITY_UPSTREAM_SOURCE` 为解压的固定上游源码目录，额外核对刷新组件和导航组件的 script/template 与上游逐字一致；可用 `COMMUNITY_WEBKIT_EXECUTABLE` 指定已安装的 WebKit 启动程序。

2026-10-28 本地验证结果：

| 场景 | 验证方式与结果 |
| --- | --- |
| iOS Safari 布局 | Chromium + iPhone 视口仿真，通过；不是 Safari 引擎或真机结论 |
| iOS PWA standalone 布局 | 模拟 standalone 与 34px 安全区、横屏 21px 安全区，通过；不是安装到主屏后的真机结论 |
| Android Chrome 布局 | Chromium + Pixel 视口仿真，通过 |
| 桌面 | Chromium 1440px、961px，通过；60px 原定位不变 |
| 临界/窄屏 | 960px、320px，通过；无横向溢出，三个快捷操作和 tooltip 均在视口内 |
| Safari/WebKit | 已尝试安装 WebKit，但宿主机缺少 GTK/ICU/GStreamer 等运行库，未能运行；仍需 iPhone Safari/PWA 真机复核 |

8 个视口用例通过，所有移动用例实测导航与控件间距均为 16px；复现旧定位重叠 22px。检查了实际祖先链、层叠遮挡、滚动后的三个快捷操作、图文筛选、回到顶部、刷新事件恰好触发一次，以及源码署名完整保留。前端生产构建、品牌静态检查和相关 ESLint/diff 检查通过。没有测试实体手机，没有部署线上服务。

证据位于 `artifacts/community-mobile-layout/checks.json` 及同目录前后截图。安全区通过测试专用 CSS 变量覆盖验证计算式；没有把测试用的手机数值写入生产偏移规则。
