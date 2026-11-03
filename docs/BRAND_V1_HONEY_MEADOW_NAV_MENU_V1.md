# 三千牛棚 · Brand V1 Honey Meadow 导航子菜单视觉统一 V1

日期：2026-11-03。范围：顶部主导航的下拉子菜单（互动 / 弹幕 / 工具 / 更多）与移动端底部菜单。

前置：[Honey Meadow 配色迁移](BRAND_V1_HONEY_MEADOW_V1.md)、[主站共享主题 V1](BRAND_V1_MULTIPAGE_V1.md)。

## 1. 现有实现审计

| 项 | 结论 |
| --- | --- |
| 组件所有者 | `components/site-navigation.tsx` 的 `SiteNavigation` 是四个下拉菜单的唯一实现；`components/site-header.tsx` 只是挂载入口。 |
| 样式所有者 | 基础结构在 `app/globals.css`（`.nav-menu-panel`、`.main-nav .nav-menu-panel .nav-bubble` 及 ≤760px 底部面板）；Brand V1 覆盖在 `app/brand-v1.css` 的阶段 A。 |
| 是否共享实现 | 是。互动、弹幕、工具、更多复用同一套 `menus` 数据、`NavigationLink` 与 `.nav-menu-panel` 结构；没有各菜单独立样式。 |
| 其他 Dropdown | 头像入口 `AccountEntry` 没有下拉面板，只负责登录/跳转账号页，不属于本组件；本轮未改。 |
| 移动端 | 同一面板在 ≤760px 变为 fixed 底部面板；滚动锁、焦点恢复、遮罩由同一组件控制，需要单独的材质覆盖。 |
| 字体 | 面板标题与菜单项已使用 `--home-font-ui`（Island 字体体系）；本轮没有新增字体或字号。 |
| 键盘 | 现有实现有 Escape、外部点击、关闭后焦点归还；Tab/Enter/Space 走原生按钮与链接。**代码中没有自定义方向键处理**，本轮未新增也未删除。 |

### 旧视觉问题

- 面板仍是墨色 1.5px 硬边 + `5px 6px 0` 深色硬投影，与 Floating 深度不符。
- 菜单项是 1px 深色矩形描边 + 9px 圆角，像输入框。
- Hover 来自全局 `a.nav-bubble.is-interactive:hover`：整块红色 `#bd584f` + 白字。
- 当前项是 `#fff0c7` + 旧金色内阴影，缺少 Meadow 语义。
- 移动端底部面板顶部是墨色 2px 实线，拖拽手柄被品牌底色覆盖成不可见的奶油色。

### 红色「夯拉榜」语义检查

代码中「夯拉榜」只是 `interactionItems` 的普通条目，与「地图」「牛知了」等完全同构：没有专用 class、没有 `href="/ranking"` 的定向样式、没有单独图标或徽标。旧红色来自全局 `a.nav-bubble.is-interactive:hover`，会作用于所有互动类条目，而不是排行榜专属。**因此红色不是业务语义，可以安全替换为蜜糖 Hover。** 本轮未改变任何链接、路由或条目。

## 2. 视觉方案

### 2.1 面板：Cream Floating

```css
[data-niu-brand] .nav-menu-panel {
  background:
    radial-gradient(110% 80% at 8% -8%, rgba(255,255,255,.92) 0%, rgba(255,255,255,.34) 36%, rgba(255,255,255,0) 68%),
    linear-gradient(155deg, #fffdf7 0%, #fff8eb 54%, #f6e7c9 100%);
  border: 1px solid var(--home-outline);   /* 浅暖金边缘 */
  box-shadow:
    inset 0 1px 0 rgba(255,255,255,.9),   /* 左上柔和高光 */
    0 3px 0 var(--home-side),             /* 适度实体厚度 */
    0 16px 34px -22px rgba(84,66,44,.5),  /* 柔和环境投影 */
    0 6px 14px -10px rgba(84,66,44,.26);
}
```

- 指示三角形与面板同底色、同 1px 暖边；没有第二层描边。
- 面板宽度、定位、`z-index`、旋转与过渡沿用原实现，没有新增容器。
- 深度顺序：Header 低 → 导航按钮 Raised-1 → 面板 Floating → 菜单项 Flat/极轻 Raised-1 → 当前项 Meadow。

### 2.2 菜单项状态

| 状态 | 处理 |
| --- | --- |
| 普通 | 奶油/浅暖米色渐变、12px 圆角、`rgba(203,187,158,.5)` 弱描边、仅顶部内高光；无强投影。 |
| Hover | 蜜糖渐变 `#fffefa → #f8e8c8` + `--home-honey-outline` 暖边；文字保持 Ink，不再使用红色/白字。 |
| Pressed | 蜜糖加深 `#fff6e2 → #f2d9a8`，`translateY(1px)`，内阴影轻微加深。 |
| 当前页 | Sage 底 + `--home-forest` 文字 + 左侧 3px Meadow 内阴影条；隐藏重复的导航圆点。 |
| Focus-visible | 3px `--home-forest` 外环，offset 2px；在奶油面板上清晰可见。 |
| 外部链接 | 保留既有 ↗ 小标记与真实链接。 |

菜单项 padding 与面板宽度完全沿用原值，点击区域没有变化。

### 2.3 移动端底部面板

- 顶部 2px 暖边、24px 上圆角、向上环境投影。
- 拖拽手柄恢复为暖米色 `rgba(169,140,92,.32)`，不再被奶油底吞掉。
- 遮罩改为暖棕 `rgba(64,47,28,.4)`。
- 双列网格、最大高度、滚动、滚动锁、焦点行为均未改。

## 3. 验证

### 3.1 几何与溢出

对 4 个菜单 × 5 个宽度（1440 / 1024 / 768 / 390 / 320）共 20 组开合检查：

- 面板都没有被 Header / Banner 裁切（`clipped: false`）。
- 菜单项无文字溢出（每项 `scrollWidth <= clientWidth`）。
- 页面 `scrollWidth` 始终等于视口宽度，无新增横向滚动。
- 打开菜单前后，主导航按钮的 x 坐标与宽度完全一致。
- 390 / 320 的底部面板打开时 `body.overflow = hidden`，关闭后恢复为空。

### 3.2 交互

- Tab：打开后焦点进入面板菜单项。
- Escape：关闭菜单并把焦点归还触发按钮。
- 外部点击：关闭菜单。
- 当前项识别：`/danmu/hot` 打开「弹幕」时当前项为「弹幕热榜」；`/stats` 打开「更多」时为「行程评分」。
- 状态截图：普通、Hover、Pressed、当前项、Focus-visible 均单独采集。

### 3.3 回归

| 项 | 结果 |
| --- | --- |
| `QUICK=1 npm run test:brand-multipage-ui` | 通过（8 unit；菜单 7 项、固定/绝对定位、滚动锁、Escape、焦点归还、键盘进入） |
| `QUICK=1 npm run test:brand-mobile-layout` | 通过（菜单锁与焦点恢复） |
| `npm run lint` | 0 error；1 个既有 warning（`deploy/community/bot-ingress-runtime.cjs`） |
| `npm run typecheck` | 通过 |
| `npm run build` | 通过（exit 0；在独立 hardlink 副本中执行，避免与 3100 dev server 争用 `.next`） |
| 控制台 | 无 pageerror / hydration 错误；本地未 mock 的 API 仍有 503（数据库未配置），与菜单无关 |

### 3.4 截图

目录 `artifacts/brand-honey/nav-menus/`（Git 忽略）：

- `before/`、`after/`：18 组；`compare/` 左右并排。
- `互动|弹幕|工具|更多-1440.png`、`互动-1024/768.png`、四个菜单的 `-390/-320.png`。
- `state-hover-1440.png`、`state-pressed-1440.png`、`state-current-1440.png`、`state-focus-1440.png`。

## 4. 修改文件

- `app/brand-v1.css`：阶段 A 下拉面板与菜单项材质/状态、移动端底部面板、焦点与减少动画。
- `docs/BRAND_V1_HONEY_MEADOW_NAV_MENU_V1.md`：本文。
- `docs/code-map.md`：主题条目补本文入口。

未改：`components/site-navigation.tsx`、`site-header.tsx`、路由/菜单数据、Header 高度与布局、主导航按钮尺寸、首页轮播、时间轴、音乐、签到、API/数据库。

## 5. 未解决与风险

1. 代码中没有方向键导航；若产品要求上下键在菜单内移动，需要单独实现并补测试（本轮未改动交互）。
2. 头像入口不是 Dropdown；其登录弹窗已在账号控件文档中处理。
3. 移动端底部面板内容超过 `76dvh` 时仍按原设计内部滚动；最后一项会被视口裁切但可滚动到，未改高度策略。
4. 面板保留原有 `rotate(.4deg)` 微倾；若希望完全水平，可另开一轮微调。
5. 构建在独立副本中验证，运行中的 dev server 未停止；未提交 Git commit、未部署。
