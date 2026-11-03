# 三千牛棚 · Brand V1 Honey Meadow 配色迁移 V1

日期：2026-11-03。方案：C · 蜜糖草地（Honey Meadow）。范围：`[data-niu-brand="v1"]` 内的 Brand V1 色彩变量与局部硬编码，以及首页时间轴材质的同族配色。

前置：[主站共享主题 V1](BRAND_V1_MULTIPAGE_V1.md)、[首页时间轴材质 V1](BRAND_V1_HOME_TIMELINE_V1.md)、[账号页控件 V1](BRAND_V1_ACCOUNT_CONTROLS_V1.md)。

## 1. 结论

把偏冷的深森林绿（`#315e4b` / `#3d7059` / `#27483a`）与冷墨色（`#27334a`）迁移为暖奶油、蜜糖/琥珀与草地绿：

- **交互深绿**统一为 Meadow Deep `#506844`（奶油白对比 5.84:1），用于导航选中、主按钮、音乐底板等承载白字的实心面。
- **装饰草绿** Meadow `#799568` 只用于时间轴虚线、手绘叶子等非文字元素，不承载白字（奶油白对比 3.15:1）。
- **蜜糖/琥珀** `#f7d68e` / `#d99d49` 用于签到、暖金厚度、星级与装饰；琥珀不用于正文文字。
- **暖墨色** `#534736` 作为品牌页正文与标题色，替代冷 navy `#27334a`。

只改颜色与配色变量：布局、组件尺寸、立体厚度、阴影层数、高光结构、圆角、Banner 图片/视频、时间轴照片、牛崽手绘美术、音乐与账号业务逻辑均未改动。

## 2. 最终 CSS Design Tokens

全部写在 `[data-niu-brand]` 作用域内，非品牌页（`/manage`、`/design-lab`、`/companion` 等）保持原 `:root` 值。

```css
[data-niu-brand] {
  /* 草地绿 */
  --home-meadow: #799568;
  --home-meadow-soft: #93ab7f;
  --home-meadow-deep: #506844;

  /* 奶油 */
  --home-cream: #fff8eb;
  --home-cream-light: #fffdf7;
  --home-paper: #f2e3c9;

  /* 交互深绿 */
  --home-sage: #eaf1e0;
  --home-sage-light: #f5f8ee;
  --home-forest: #506844;
  --home-forest-light: #5a744b;
  --home-forest-raise: #5a744b;
  --home-forest-deep: #43573a;
  --home-forest-hover-raise: #5c784c;
  --home-forest-hover: #587750;
  --home-forest-hover-deep: #4a5f40;
  --home-forest-press-raise: #4b6242;
  --home-forest-press: #415539;
  --home-forest-press-deep: #374832;

  /* 蜜糖 / 琥珀 */
  --home-honey: #f7d68e;
  --home-honey-light: #ffe9bd;
  --home-honey-sun: #f2c97e;
  --home-honey-sun-deep: #f0c574;
  --home-honey-action: #ffe4ae;
  --home-honey-action-hover: #ffefc9;
  --home-honey-deep: #d99d49;
  --home-honey-outline: #b98333;
  --home-honey-side: #c88f3f;
  --home-honey-side-strong: #d7963f;
  --home-honey-ink: #8a5a1f;
  --home-honey-number: #a5621c;

  /* 文字与边缘 */
  --home-ink: #534736;
  --home-muted: #786753;
  --home-outline: #d9c7a6;
  --home-side: #e7d6b8;
  --home-sage-outline: #c3cfb4;
  --home-sage-side: #b2c1a0;
  --home-forest-outline: #3e5134;
  --home-forest-side: #3a4a30;

  /* 品牌页内的既有组件继承暖色基底（只换颜色 token） */
  --paper: #f2e3c9;
  --paper-light: #fff8eb;
  --paper-deep: #e9d7b9;
  --ink: #534736;
  --ink-soft: #786753;
  --forest: #506844;
  --forest-dark: #43573a;
  --brass: #d99d49;
  --brass-light: #f7d68e;
  --line: rgba(83, 71, 54, 0.18);

  color: var(--home-ink);
}
```

原有的高光/接触阴影结构保留，仅把阴影色从冷绿/冷棕调整为暖棕：

```css
--home-top-light: inset 1px 2px 0 rgba(255, 255, 255, 0.88);
--home-contact: 0 6px 5px -4px rgba(84, 66, 44, 0.22);
--home-ambient: 4px 16px 26px -17px rgba(84, 66, 44, 0.24);
```

## 3. 关键映射

| 区域 | 迁移前 | 迁移后 |
| --- | --- | --- |
| 导航选中 / 主按钮 / 音乐底板 | `#3d7059 → #315e4b → #27483a` | `#5a744b → #506844 → #43573a`（同结构渐变） |
| 导航选中 hover / 按下 | `#43785f` / `#356551` / `#2a4c3d`，按下 `#35634f…` | `#5c784c` / `#587750` / `#4a5f40`，按下 `#4b6242…` |
| 导航 hover 背景 | 全局 `#fff0c7` / 互动入口红色 `#bd584f` | 奶油+蜜糖 `#fffefa → #f8e8c8`；互动入口鼠尾草加深 |
| Header 底板 | `#fffcf4 → #fbf3e3 → #f6ebd7`，底边 `#e2c992` | `#fffdf8 → #fff8eb → #f8edd6`，底边 `#e7cb98` |
| 签到待签 | `#ffe1a0 → #edb95f`，边 `#b5813a`，厚度 `#c08b3e` | `#ffe4ae → #f0c574`，边 `#b98333`，厚度 `#c88f3f` |
| 签到已签 | Sage 浅底 + 深绿字 | 保持结构，深绿改为 `#506844`（对比 5.74:1） |
| 人数胶囊 | Cream + 墨色数字 | 新 Cream + 琥珀数字 `#a5621c`；其余文字保持 muted |
| Dropdown 菜单项 | 墨边 + `rgba(255,250,240,.75)` | 奶油纸面 + 暖描边；hover 蜜糖边；当前项 Honey 底 + 琥珀内阴影 |
| 音乐播放器 | 森林绿渐变 + 旧金色 | Meadow Deep 渐变 + 蜜糖图标 / Honey Light 小标签 |
| Banner / 卡片 / 标签 | 冷墨色标题、旧金边 | 暖墨标题、暖描边、琥珀厚度（继承 token 的组件自动生效） |
| 首页时间轴纸面 | `#fdf5e6 / #f8efdd / #eee0c6` | `#fff8eb / #fcf2df / #f2e4cb` |
| 时间轴路线 / 叶子 / 星芒 | `#3f7365`、`#7f9a86`、`#c09a5e` | 进度 `#506844`、未走虚线 `rgba(121,149,104,.55)`（Meadow）、叶子 `#799568`、星芒 `#d99d49` |
| 正文 / 次要文字 | `#27334a` / `#626779` | `#534736` / `#786753` |

## 4. 对比度检查

按 WCAG 2.1 相对亮度计算（奶油白取 `#fff8eb`）：

| 前景 / 背景 | 对比度 | 结论 |
| --- | --- | --- |
| `#534736` / `#fff8eb` | 8.56 | AA 正文 |
| `#534736` / `#f2e3c9` | 7.15 | AA 正文 |
| `#fff8eb` / `#506844` | 5.84 | AA 正文（导航选中、主按钮） |
| `#fff8eb` / `#5a744b` | 4.93 | AA 渐变亮部 |
| `#fff8eb` / `#5c784c` | 4.68 | AA hover 亮部 |
| `#fff8eb` / `#799568` | 3.15 | **仅装饰**，禁止白字 |
| `#786753` / `#fff8eb` | 5.15 | AA 次要文字 |
| `#3d2c12` / `#f7d68e` | 9.55 | AAA 蜜糖按钮 |
| `#3d2c12` / `#ffe4ae` | 10.82 | AAA 签到待签 |
| `#8a5a1f` / `#fff8eb` | 5.58 | AA 小标题（Amber Ink） |
| `#a5621c` / `#fff8eb` | 4.56 | AA 访客人数强调（琥珀） |
| `#ffe9bd` / `#506844` | 5.18 | AA 音乐小标签 |
| `#506844` / `#f5f8ee` | 5.74 | AA 已签到文字 |
| `#506844` / `#eaf1e0` | 5.33 | AA 互动入口 |
| `#8f2a31` / `#fff8eb` | 7.82 | AA 危险操作 |
| `#d99d49` / `#fff8eb` | 2.24 | **仅边框/厚度/装饰**，不用于文字 |
| `#f7d68e` / `#506844` | 4.40 | 仅圆点/图标，不用于小字 |
| `#fffdF7` / `#e4658a`（B 站按钮） | 3.16 | 既有问题（外部品牌粉），本轮未改 |

草绿 `#799568` 上的奶油白只有 3.15:1，因此所有交互实心面使用 Meadow Deep `#506844`；装饰草绿只出现在时间轴虚线、叶子和低对比底纹。

访客人数胶囊的强调色单独说明：推荐值 `#d99d49` 在奶油底上只有 2.24:1，不能直接作为 15px 文字使用，因此数字取同色系的深一档琥珀 `#a5621c`（4.56:1），其余“已经有 / 位小牛崽来过”保持 `--home-muted`，字号、字重、胶囊尺寸与交互均未改。对比图：`artifacts/brand-honey/visitor-number/compare-1440.png`。

## 5. 前后对比截图

目录 `artifacts/brand-honey/`（Git 忽略）：

- `before/`：迁移前 15 张；`after/`：迁移后同内容、同尺寸 15 张；`compare/`：左右并排对比 15 张。
- 覆盖：`home-1440/1024/768/390/320`、`nav-current/hover/focus-1440`、`dropdown-1440`、`checkin-idle/done-1440`、`music-1440`、`stats-1440`、`account-1440`、`people-1440`。
- 补充：`after/music-full-1440.png`（播放器展开后的完整上下文）。

关键对比：

| 场景 | 对比图 |
| --- | --- |
| 首页 1440 | `compare/home-1440.png` |
| 导航选中（/stats） | `compare/nav-current-1440.png` |
| 导航 hover | `compare/nav-hover-1440.png` |
| 导航键盘焦点 | `compare/nav-focus-1440.png` |
| Dropdown | `compare/dropdown-1440.png` |
| 签到待签 / 已签 | `compare/checkin-idle-1440.png` / `compare/checkin-done-1440.png` |
| 音乐播放器 | `compare/music-1440.png` |
| 统计页 / 账号页 / 人物页 | `compare/stats-1440.png` / `compare/account-1440.png` / `compare/people-1440.png` |
| 移动端 390 / 320 | `compare/home-390.png` / `compare/home-320.png` |

## 6. 验证结果

| 项 | 结果 |
| --- | --- |
| 视觉对比 | 1440/1024/768/390/320 五档均为同内容、同尺寸；布局与组件尺寸无变化 |
| 导航状态 | 默认、选中、hover、键盘焦点（`outline: 3px #506844`）均通过；hover 不再出现旧红块 |
| 签到状态 | 未签（蜜糖）/ 已签（Sage + 深绿）/ 加载与失败沿用原状态机 |
| Dropdown | 奶油面板 + 暖描边菜单项；当前项 Honey 底；键盘/焦点行为未变 |
| 音乐播放器 | 底板与播放按钮为 Meadow Deep + 蜜糖；网易云 iframe 为外部白底（不可改） |
| Banner / 标签 / 卡片 | 标题、eyebrow、卡片描边与厚度随 token 暖化；未改尺寸与阴影层数 |
| 样式隔离 | `/design-lab` 仍为 `--ink: #27334a`、`--paper: #fff1d7`；`/` 与 `/account` 为暖色 token，属性作用域未扩大 |
| `QUICK=1 npm run test:brand-multipage-ui` | 通过（exit 0，8 个 unit，无 errors/hydration） |
| `QUICK=1 npm run test:brand-mobile-layout` | 通过（exit 0，6 个 unit，菜单锁与焦点恢复正常） |
| `CHECKIN_UI_URL=http://127.0.0.1:3100 npm run test:checkin-ui` | 通过（桌面 / 390 / 320） |
| `ACCOUNT_UI_URL=http://127.0.0.1:3100 npm run test:account-ui` | 通过（桌面 / 390 / 320） |
| `npm run lint` | 0 error；1 个既有 warning（`deploy/community/bot-ingress-runtime.cjs` 未使用变量，与本轮无关） |
| `npm run typecheck` | 通过 |
| `npm run build` | 通过（exit 0，75 页静态生成）。在独立 hardlink 副本中执行，避免与运行中的 dev server 争用 `.next`；未部署 |
| 控制台 | 无新增页面错误；账号页在本地 mock 下与迁移前一样出现「账号服务暂时不可用」提示（同像素位置，环境既有） |

## 7. 修改文件

- `app/brand-v1.css`：Token 重写、阶段 A–G 内 135 处硬编码色替换、导航 hover 背景、Dropdown 菜单项、时间轴/弹窗/账号控件的配色微调。
- `app/home-brand.css`：首页时间轴纸面、路线、叶子、星芒配色。
- `docs/code-map.md`：主题条目补充 Honey Meadow 文档入口。
- `docs/BRAND_V1_HONEY_MEADOW_V1.md`：本文。

未改：`app/globals.css`、`app/account.css`、`app/brand-v1.css` 之外任何页面结构、API、数据库、字体或第三方资源。

## 8. 未解决与风险

1. **未覆盖页面**：管理后台、独立 Vue 社区、`/companion`、`/design-lab`、`/games/merge-calf` 等不参与品牌作用域，保持原配色。
2. **未迁移组件**：`/people` 人物卡等仍使用 `globals.css` 的墨色硬边框，正文已随 token 变暖，边框仍是冷 ink；属于后续内容级迁移。
3. **Footer** 仍是深 navy（多页 V1 明确未纳入）；跳过导航链接的焦点环仍用全局旧金 `--brass`（在品牌作用域外，对比度偏低）。
4. **音乐播放器** 的网易云 iframe 为外部白底，无法随主题换色。
5. **B 站粉色按钮**白字对比 3.16:1，属既有外部品牌色问题，本轮按要求未替换语义/外部品牌色。
6. 未做 Firefox / Safari / 真机验证；`backdrop-filter` 不支持的浏览器仍有暖色遮罩。
7. 生产构建在独立副本中验证；运行中的 dev server（3100）未停止，`.next` 未与本轮构建争用。
8. 未提交 Git commit、未部署，等待人工验收。

## 9. 复现

```sh
# 本地预览（已有 3100 服务时直接复用）
BETTER_AUTH_URL=http://localhost:3100 NEXT_PUBLIC_SITE_URL=http://localhost:3100 npx next dev --webpack -p 3100

# 检查：/、/stats、/account、/people，宽度 1440/1024/768/390/320
# 导航默认/选中/hover/焦点、签到两态、Dropdown、音乐面板、Banner、卡片与标签
# 前后截图与对比图保存在 artifacts/brand-honey（Git 忽略）

QUICK=1 npm run test:brand-multipage-ui
QUICK=1 npm run test:brand-mobile-layout
CHECKIN_UI_URL=http://127.0.0.1:3100 npm run test:checkin-ui
ACCOUNT_UI_URL=http://127.0.0.1:3100 npm run test:account-ui
npm run lint && npm run typecheck
```
